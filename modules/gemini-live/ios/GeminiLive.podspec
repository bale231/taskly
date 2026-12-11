Pod::Spec.new do |s|
  s.name           = 'GeminiLive'
  s.version        = '1.0.0'
  s.summary        = 'Conversazione vocale in tempo reale con Gemini Live'
  s.description    = 'WebSocket verso Gemini Live, microfono in ingresso e voce in uscita'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4',
    :tvos => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
