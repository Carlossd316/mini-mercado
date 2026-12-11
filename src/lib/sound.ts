"use client";

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioContext) {
    sharedAudioContext = new AudioCtx();
  }
  if (sharedAudioContext.state === "suspended") {
    sharedAudioContext.resume().catch(() => {});
  }
  return sharedAudioContext;
}

function playTone(
  frequency: number,
  durationMs: number,
  type: OscillatorType = "sine",
  volume = 0.22,
  delayMs = 0
) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const start = ctx.currentTime + delayMs / 1000;
  const end = start + durationMs / 1000;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(start);
  osc.stop(end + 0.02);
}

/** Clássico "BIP" agudo de leitor de código de barras de supermercado */
export function playScannerBeep() {
  playTone(2350, 95, "square", 0.12, 0);
}

/** Alerta duplo quando código não está cadastrado ou requer atenção */
export function playWarningAlert() {
  playTone(620, 120, "triangle", 0.22, 0);
  playTone(480, 180, "triangle", 0.22, 140);
}

/** Som suave quando uma cobrança chega na Maquininha via Realtime */
export function playPaymentRequestSound() {
  playTone(784, 110, "sine", 0.2, 0); // G5
  playTone(1046.5, 160, "sine", 0.22, 120); // C6
}

/** Som alegre de pagamento APROVADO (estilo maquininha moderna) */
export function playApprovedSound() {
  playTone(523.25, 100, "sine", 0.2, 0); // C5
  playTone(659.25, 100, "sine", 0.2, 95); // E5
  playTone(783.99, 110, "sine", 0.22, 190); // G5
  playTone(1046.5, 260, "sine", 0.24, 290); // C6
}

/** Som grave de erro / transação RECUSADA */
export function playRejectedSound() {
  playTone(300, 180, "sawtooth", 0.16, 0);
  playTone(210, 320, "sawtooth", 0.18, 200);
}

/** Clique sutil para leitura NFC / interação de teclado */
export function playTapSound() {
  playTone(1320, 55, "sine", 0.14, 0);
}

