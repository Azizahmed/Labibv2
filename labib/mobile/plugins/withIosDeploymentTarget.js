/**
 * Raises the generated iOS Podfile and Xcode project deployment target to iOS 18.0 so LabibVoice's Core ML
 * Cohere Transcribe 2 Nano runtime compiles cleanly on Xcode 16+.
 */
const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod, withXcodeProject } = require('expo/config-plugins');

module.exports = function withIosDeploymentTarget(config) {
  config = withXcodeProject(config, (c) => {
    const configs = c.modResults.pbxXCBuildConfigurationSection();
    for (const key of Object.keys(configs)) {
      const cfg = configs[key];
      if (cfg && typeof cfg === 'object' && cfg.buildSettings) {
        cfg.buildSettings.IPHONEOS_DEPLOYMENT_TARGET = '18.0';
      }
    }
    return c;
  });

  return withDangerousMod(config, ['ios', async (c) => {
    const podfilePath = path.join(c.modRequest.platformProjectRoot, 'Podfile');
    if (fs.existsSync(podfilePath)) {
      let pod = fs.readFileSync(podfilePath, 'utf8');
      pod = pod.replace(/platform :ios,\s*[^\r\n]+/, "platform :ios, '18.0'");
      if (!pod.includes("config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '18.0'")) {
        pod = pod.replace(
          /post_install do \|installer\|/,
          "post_install do |installer|\n    installer.pods_project.targets.each do |t|\n      t.build_configurations.each do |cfg|\n        cfg.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '18.0'\n      end\n    end",
        );
      }
      fs.writeFileSync(podfilePath, pod);
    }
    return c;
  }]);
};
