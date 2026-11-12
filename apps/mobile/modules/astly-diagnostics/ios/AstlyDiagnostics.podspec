Pod::Spec.new do |s|
  s.name           = 'AstlyDiagnostics'
  s.version        = '1.0.0'
  s.summary        = 'Hardware probes for Astly Check'
  s.description    = 'Native probes that return raw hardware measurements. Scoring happens in TypeScript.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4',
    :tvos => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Declares the required-reason APIs the probes use (disk space).
  s.resource_bundles = {'AstlyDiagnostics_privacy' => ['PrivacyInfo.xcprivacy']}

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
