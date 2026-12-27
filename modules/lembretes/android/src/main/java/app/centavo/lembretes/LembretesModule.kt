package app.centavo.lembretes

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Avisos marcados no próprio aparelho, sem servidor e sem a biblioteca de mensagens do Google. */
class LembretesModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Lembretes")

    // Troca a lista inteira. É um JSON de { "dia": "AAAA-MM-DD", "texto": "..." }.
    AsyncFunction("guardar") { lista: String -> Agenda.guardar(context, lista) }

    AsyncFunction("limpar") { -> Agenda.limpar(context) }

    // Se o Android deixa os avisos aparecerem.
    AsyncFunction("liberados") { -> Agenda.liberados(context) }
  }
}
