// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Aziz Ahmed

// The machine: one VZVirtualMachine, Linux, EFI boot.
//
//  * a raw disk (Virtualization.framework does not read qcow2) and the
//    cloud-init seed (an ISO labelled cidata) as virtio block devices;
//  * an entropy device, a vsock device, a serial log;
//  * NO network device, no graphics, no keyboard, no shared folder, no
//    clipboard, no audio: the screen and the keys go through the helper in
//    the machine (VNC over vsock), and everything that leaves goes through
//    labib-vmd's door.
//
// Every use of the VZVirtualMachine is on the main queue (the framework's
// requirement for a machine made there).

import Foundation
import LabibVZCore
import Virtualization

struct MachineError: Error, CustomStringConvertible {
    let description: String
}

@available(macOS 13.0, *)
final class Machine: NSObject, VZVirtualMachineDelegate {
    let options: RunOptions
    let vm: VZVirtualMachine
    private var bridge: VsockBridge?
    private let output: Output

    init(options: RunOptions, output: Output) throws {
        self.options = options
        self.output = output
        let configuration = VZVirtualMachineConfiguration()

        let cpus = min(
            max(options.cpus, VZVirtualMachineConfiguration.minimumAllowedCPUCount),
            VZVirtualMachineConfiguration.maximumAllowedCPUCount
        )
        configuration.cpuCount = cpus
        let wanted = UInt64(options.memoryMiB) * 1024 * 1024
        configuration.memorySize = min(
            max(wanted, VZVirtualMachineConfiguration.minimumAllowedMemorySize),
            VZVirtualMachineConfiguration.maximumAllowedMemorySize
        )

        configuration.platform = VZGenericPlatformConfiguration()

        // EFI boot: Debian's cloud image has a boot loader on its EFI system
        // partition. The variable store persists between starts.
        let boot = VZEFIBootLoader()
        let storeURL = URL(fileURLWithPath: options.efiVars)
        if FileManager.default.fileExists(atPath: options.efiVars) {
            boot.variableStore = VZEFIVariableStore(url: storeURL)
        } else {
            boot.variableStore = try VZEFIVariableStore(creatingVariableStoreAt: storeURL, options: [])
        }
        configuration.bootLoader = boot

        // Storage: the machine's disk (read and write) and the seed (read only).
        let disk = try VZDiskImageStorageDeviceAttachment(
            url: URL(fileURLWithPath: options.disk),
            readOnly: false,
            cachingMode: .automatic,
            synchronizationMode: .fsync
        )
        let seed = try VZDiskImageStorageDeviceAttachment(
            url: URL(fileURLWithPath: options.seed),
            readOnly: true,
            cachingMode: .automatic,
            synchronizationMode: .none
        )
        configuration.storageDevices = [
            VZVirtioBlockDeviceConfiguration(attachment: disk),
            VZVirtioBlockDeviceConfiguration(attachment: seed),
        ]

        configuration.entropyDevices = [VZVirtioEntropyDeviceConfiguration()]
        configuration.socketDevices = [VZVirtioSocketDeviceConfiguration()]

        // The console goes to a file, for the person's support and for
        // labib-vmd's "the machine ended while starting" message.
        if !options.serial.isEmpty {
            let port = VZVirtioConsoleDeviceSerialPortConfiguration()
            port.attachment = try VZFileSerialPortAttachment(
                url: URL(fileURLWithPath: options.serial),
                append: true
            )
            configuration.serialPorts = [port]
        }

        // `networkDevices` is left empty on purpose. A test in the README's
        // checklist: the machine has no network interface but lo.
        precondition(configuration.networkDevices.isEmpty, "the machine must have no network device")

        try configuration.validate()
        self.vm = VZVirtualMachine(configuration: configuration)
        super.init()
        self.vm.delegate = self
    }

    // MARK: Life

    /// Starts the machine; "ready" is said when it runs and the sockets listen.
    func start() {
        output.send(.event(.state("starting")))
        vm.start { [self] result in
            switch result {
            case .success:
                guard let device = vm.socketDevices.first as? VZVirtioSocketDevice else {
                    fail("the machine has no vsock device")
                    return
                }
                let bridge = VsockBridge(device: device, options: options)
                if let why = bridge.start() {
                    fail(why)
                    return
                }
                self.bridge = bridge
                output.send(.event(.state("running")))
                output.send(.event(.ready))
            case let .failure(error):
                fail("the machine could not start: \(error.localizedDescription)")
            }
        }
    }

    /// Reports a failure and ends the helper.
    func fail(_ why: String) -> Never {
        output.send(.event(.error(why)))
        bridge?.stop()
        output.flush()
        exit(1)
    }

    private func finish(code: Int32) -> Never {
        bridge?.stop()
        output.send(.event(.state("stopped")))
        output.send(.event(.stopped))
        output.flush()
        exit(code)
    }

    // MARK: VZVirtualMachineDelegate

    func guestDidStop(_ virtualMachine: VZVirtualMachine) {
        finish(code: 0)
    }

    func virtualMachine(_ virtualMachine: VZVirtualMachine, didStopWithError error: Error) {
        fail("the machine stopped with an error: \(error.localizedDescription)")
    }

    // MARK: Commands (from labib-vmd)

    /// Answers one command. Called on the main queue.
    func handle(_ command: Command) {
        let id = command.id
        func ok(_ text: String = "") { output.send(.reply(id: id, ok: true, text: text)) }
        func err(_ text: String) { output.send(.reply(id: id, ok: false, text: text)) }
        switch command.verb {
        case .state:
            ok(stateName(vm.state))
        case .pause:
            guard vm.canPause else { return err("the machine cannot be paused now (\(stateName(vm.state)))") }
            vm.pause { result in
                switch result {
                case .success:
                    self.output.send(.event(.state("paused")))
                    ok()
                case let .failure(error): err(error.localizedDescription)
                }
            }
        case .resume:
            guard vm.canResume else { return err("the machine cannot be resumed now (\(stateName(vm.state)))") }
            vm.resume { result in
                switch result {
                case .success:
                    self.output.send(.event(.state("running")))
                    ok()
                case let .failure(error): err(error.localizedDescription)
                }
            }
        case .powerButton:
            // The guest's own shutdown (ACPI power button).
            do {
                try vm.requestStop()
                ok()
            } catch {
                err(error.localizedDescription)
            }
        case .stop, .quit:
            let quitting = command.verb == .quit
            guard vm.canStop else {
                ok("already stopped")
                if quitting { finish(code: 0) }
                return
            }
            // Stops the machine at once (the guest does not shut down).
            vm.stop { error in
                if let error = error {
                    err(error.localizedDescription)
                } else {
                    ok()
                }
                // `guestDidStop` is not called for a stop we asked for.
                self.finish(code: 0)
            }
        }
    }

    /// The input closed or a signal came: the machine is stopped at once and
    /// the helper ends.
    func shutDown() {
        if vm.canStop {
            vm.stop { _ in self.finish(code: 0) }
        } else {
            finish(code: 0)
        }
    }

    /// The state's name in the protocol. Labib neither saves nor restores a machine's memory, but both are states of the
    /// framework (macOS 14): the person is told which one keeps the machine from being paused or resumed.
    private func stateName(_ state: VZVirtualMachine.State) -> String {
        if #available(macOS 14.0, *) {
            if state == .saving { return "saving" }
            if state == .restoring { return "restoring" }
        }
        switch state {
        case .stopped: return "stopped"
        case .running: return "running"
        case .paused: return "paused"
        case .error: return "error"
        case .starting: return "starting"
        case .pausing: return "pausing"
        case .resuming: return "resuming"
        case .stopping: return "stopping"
        // (not `@unknown`: the two above can't be named in here, as the package starts at macOS 12)
        default: return "unknown"
        }
    }
}
