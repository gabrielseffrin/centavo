package app.centavo.lembretes

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Chamado pelo alarme, ao ligar o aparelho, ao atualizar o app e ao mudar de fuso. */
class Despertador : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = Agenda.acordar(context)
}
