Pod::Spec.new do |s|
  s.name           = 'AstlyDiagnostics'
  s.version        = '1.0.0'
  s.summary        = 'Hardware probes for Astly Check'
  s.description    = 'Native probes that return raw hardware measurements. Scoring happens in TypeScript.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  # iOS and iPadOS only: the probes use CoreNFC, CoreTelephony, CoreMotion and AVAudioSession.
  s.platforms      = {
    :ios => '16.4'
  }
  # Swift 5 language mode, like the Expo SDK modules.
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.frameworks = [
    'AudioToolbox',
    'AVFoundation',
    'CoreBluetooth',
    'CoreHaptics',
    'CoreLocation',
    'CoreMedia',
    'CoreMotion',
    'CoreTelephony',
    'CoreVideo',
    'LocalAuthentication',
    'Network',
    'UIKit'
  ]
  # Weak, so the app still launches where the NFC framework is missing.
  s.weak_frameworks = ['CoreNFC']

  # Declares the required-reason APIs the probes use (disk space, system boot time).
  s.resource_bundles = {'AstlyDiagnostics_privacy' => ['PrivacyInfo.xcprivacy']}

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
