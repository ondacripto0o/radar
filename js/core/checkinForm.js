// Preguntas del check-in previo al trade (copiadas de tu formulario "Pre-Trade Check · Trading").
// Se usarán en la fase 2: botón "Hacer check-in" en la herramienta de posición larga/corta.
// Las respuestas se guardan con fecha y hora en el historial de check-ins.

export const CHECKIN_FORM = {
  title: "Pre-Trade Check",
  subtitle: "⚡ La pausa antes del clic.",
  questions: [
    { id: "feeling", type: "single", required: true, title: "¿Cómo me siento ahora mismo?",
      help: "Marca uno antes de mirar el chart.",
      options: ["claridad", "calma", "urgencia", "revancha", "fomo", "aburrimiento"],
      stopIf: ["urgencia", "revancha", "fomo", "aburrimiento"], stop: "risk-state" },
    { id: "pause", type: "multi", required: false, title: "Antes de seguir, hago la pausa:",
      help: "2 min respiración · \"Estoy aquí para seguir el plan. Dejo ir el resultado.\" · 1 min visualización: ¿cómo actúa mi mejor versión?",
      options: ["Respiración 2 min hecha", "Visualización 1 min hecha", "Frase recordada: \"sigo el plan, dejo ir el resultado\""] },
    { id: "tradeNumber", type: "single", required: true, title: "¿Qué número de trade es hoy?",
      options: ["1", "2", "3 o más"], stopIf: ["3 o más"], stop: "too-many", auto: "tradesToday" },
    { id: "lossesToday", type: "single", required: true, title: "¿Cuántas pérdidas llevo hoy?",
      options: ["0", "1", "2 o más"], stopIf: ["2 o más"], stop: "two-losses", auto: "lossesToday" },
    { id: "setup", type: "single", required: true, title: "Calidad del setup",
      help: "A = textbook Velez, contexto claro, MA/pivote limpios, tendencia a favor. B = OK pero falta algo. C = forzado, \"ya quiero entrar\".",
      options: ["A", "B", "C"], stopIf: ["C"], stop: "setup-c" },
    { id: "otherSide", type: "single", required: true, title: "¿Tomaría este trade si fuera el lado contrario?",
      help: "Si tu respuesta sincera es \"no lo tomaría short\" (o long), tampoco lo tomes en la otra dirección. Tu data: longs 31% WR vs shorts 62% WR.",
      options: ["Sí", "No"] },
    { id: "withTrend", type: "single", required: true, title: "¿Estoy a favor de la tendencia y lejos de fuerza contraria?",
      options: ["Sí", "No"], stopIf: ["No"], stop: "counter-trend" },
    { id: "maxLoss", type: "single", required: true, title: "¿La pérdida máxima de este trade es ≤ $60?",
      help: "Si no, reduce tamaño. NUNCA aprietes el SL para que el riesgo entre. \"SL muy ajustado\" te ha costado -$4,275 históricos.",
      options: ["Sí", "No"], auto: "maxLossOk" },
    { id: "notes", type: "text", required: false, title: "Comentarios / notas",
      help: "Contexto, razón específica, sensación, lo que pasaba en tu vida hoy, etc. Opcional." },
  ],
  stops: {
    "risk-state": { title: "🛑 PARA. RESPIRA.", text: "Marcaste un estado de riesgo (urgencia / revancha / fomo / aburrimiento).\n\nTu data dice que en este estado pierdes 8 de cada 10 trades.\n\nCierra la plataforma 30 minutos. Camina. Vuelve solo si el estado cambió.\n\nHoy NO se entra." },
    "too-many": { title: "🛑 DÍA CERRADO — demasiados trades.", text: "Tu data: 3+ trades en un día = pérdida acumulada.\n\nHoy ya operaste lo suficiente. Cierra plataforma.\nMañana es otro día." },
    "two-losses": { title: "🛑 DÍA CERRADO — 2+ pérdidas.", text: "Después de 2 pérdidas seguidas, tu WR cae a 31%.\n\nNo es momento de \"recuperar\". Cierra plataforma.\nMañana es otro día." },
    "setup-c": { title: "🛑 SETUP C = NO SE ENTRA.", text: "Si lo calificaste como C, sabes que es forzado.\n\nMejor perderse un trade que tomar uno mediocre.\nEspera el siguiente. Va a llegar." },
    "counter-trend": { title: "🛑 CONTRATENDENCIA.", text: "Tu data: contratendencia o cerca de fuerza contraria = WR 4-15%.\n\nEs de los peores tags de tu histórico.\nNo entres. Espera el setup a favor." },
  },
  maxLossUsd: 60,
};
