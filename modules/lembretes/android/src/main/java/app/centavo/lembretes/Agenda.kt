package app.centavo.lembretes

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.GregorianCalendar

/**
 * O que falta avisar. Fica fora do banco cifrado, porque o aviso chega com o app trancado: por isso guarda só o dia e a
 * frase, sem valor nem nome. Há um alarme por vez, o do próximo.
 */
internal object Agenda {
  private const val CANAL = "vencimentos"
  private const val LISTA = "lista"
  private const val HORA = 9
  private const val DAS_9_A_MEIA_NOITE_MS = 15 * 60 * 60 * 1000L

  /** Troca a lista inteira. */
  @Synchronized
  fun guardar(context: Context, lista: String) {
    val agora = System.currentTimeMillis()
    // O que já apareceu saiu da lista guardada. O que passou da hora e continua nela é de um alarme atrasado: ainda falta.
    val atrasou = ler(context).any { quando(it) <= agora }
    val nova = emLista(lista).filter { atrasou || quando(it) > agora }
    gravar(context, nova)
    marcarProximo(context, nova)
  }

  /** Tira da tela os que já apareceram. */
  fun limpar(context: Context) = NotificationManagerCompat.from(context).cancelAll()

  /** Mostra os de hoje, esquece os que já passaram e marca o próximo. */
  @Synchronized
  fun acordar(context: Context) {
    val agora = System.currentTimeMillis()
    val (chegaram, faltam) = ler(context).partition { quando(it) <= agora }
    gravar(context, faltam)
    // Cada aviso só vale no dia dele, na tela ou à espera de o aparelho ser ligado: no seguinte, "amanhã" já estaria errado.
    for (lembrete in chegaram) {
      val resta = quando(lembrete) + DAS_9_A_MEIA_NOITE_MS - agora
      if (resta > 0) mostrar(context, lembrete.getString("texto"), resta)
    }
    marcarProximo(context, faltam)
  }

  fun liberados(context: Context): Boolean {
    val avisos = NotificationManagerCompat.from(context)
    criarCanal(avisos)
    val canal = avisos.getNotificationChannelCompat(CANAL)
    return avisos.areNotificationsEnabled() && canal?.importance != NotificationManagerCompat.IMPORTANCE_NONE
  }

  private fun arquivo(context: Context) = context.getSharedPreferences("lembretes", Context.MODE_PRIVATE)

  private fun gravar(context: Context, lembretes: List<JSONObject>) =
    arquivo(context).edit().putString(LISTA, JSONArray(lembretes).toString()).apply()

  private fun ler(context: Context) = emLista(arquivo(context).getString(LISTA, null) ?: "[]")

  private fun emLista(texto: String): List<JSONObject> {
    val lista = JSONArray(texto)
    return List(lista.length()) { lista.getJSONObject(it) }
  }

  /** As 9h do dia, no fuso em que o aparelho está agora. */
  private fun quando(lembrete: JSONObject): Long {
    val (ano, mes, dia) = lembrete.getString("dia").split("-").map { it.toInt() }
    return GregorianCalendar(ano, mes - 1, dia, HORA, 0).timeInMillis
  }

  private fun marcarProximo(context: Context, faltam: List<JSONObject>) {
    val alarmes = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val despertar = PendingIntent.getBroadcast(
      context, 0, Intent(context, Despertador::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val proximo = faltam.minOfOrNull { quando(it) }
    // Pode atrasar até 1 hora. O de hora exata pediria mais uma permissão.
    if (proximo == null) alarmes.cancel(despertar)
    else alarmes.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, proximo, despertar)
  }

  private fun criarCanal(avisos: NotificationManagerCompat) = avisos.createNotificationChannel(
    NotificationChannelCompat.Builder(CANAL, NotificationManagerCompat.IMPORTANCE_DEFAULT).setName("Vencimentos").build())

  // Sem a permissão, o Android só não mostra.
  @SuppressLint("MissingPermission")
  private fun mostrar(context: Context, texto: String, resta: Long) {
    val avisos = NotificationManagerCompat.from(context)
    criarCanal(avisos)
    val abrir = context.packageManager.getLaunchIntentForPackage(context.packageName)
      ?.let { PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE) }
    val aviso = NotificationCompat.Builder(context, CANAL)
      .setSmallIcon(R.drawable.lembrete)
      .setColor(Color.rgb(0xA3, 0x4A, 0x24))
      .setContentTitle(texto)
      .setContentIntent(abrir)
      .setAutoCancel(true)
      .setTimeoutAfter(resta)
      .build()
    avisos.notify(texto.hashCode(), aviso)
  }
}
