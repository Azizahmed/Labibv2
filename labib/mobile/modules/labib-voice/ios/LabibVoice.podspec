require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json'))) rescue { 'version' => '0.1.0', 'description' => 'LabibVoice' }

Pod::Spec.new do |s|
  s.name           = 'LabibVoice'
  s.version        = package['version'] || '0.1.0'
  s.summary        = 'Labib on-device speech and audio for iOS'
  s.description    = 'Cohere Transcribe 2 Nano Core ML STT, overlapped Arabic/English detection, resumable SHA-256 downloads, and low-latency audio capture/playback.'
  s.license        = 'Apache-2.0'
  s.author         = 'Labib'
  s.homepage       = 'https://labib.bot'
  s.platforms      = { :ios => '18.0' }
  s.swift_version  = '5.9'
  s.source         = { :git => 'https://labib.bot/local.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '*.swift', 'Vendor/NanoRuntime/Runtime.swift', 'Vendor/NanoRuntime/Sources/*.swift'
  s.frameworks   = 'AVFoundation', 'CoreML', 'Accelerate', 'CryptoKit', 'Speech', 'Network', 'IOSurface'
  s.libraries    = 'z'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
