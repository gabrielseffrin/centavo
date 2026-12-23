# O ML Kit cria estas classes por reflexão. Sem a regra, o leitor falha só na versão final.
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); }

# A cada leitura, o ML Kit avisa o Google Play Services do aparelho (nome do app, horário e
# resultado). O aviso passa por outro app, e a falta da permissão de internet não o impede.
# As duas regras tiram essa chamada do código. `zzue` é nome interno da versão 19.1.0 de
# play-services-mlkit-text-recognition-common; TelemetryLogging vem de play-services-base (18.5.0).
# Se um nome mudar, a regra para de valer sem aviso. Ao atualizar o leitor ou a expo-camera, confira
# no APK, pelo mapping.txt, que TextRecognizerTaskWithResource não cita TelemetryData.
-assumenosideeffects class com.google.android.gms.internal.mlkit_vision_text_common.zzue {
  public final void zzc(int, int, long, long);
}
-assumenosideeffects class com.google.android.gms.common.internal.TelemetryLogging {
  public static ** getClient(...);
}
