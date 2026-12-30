let context: AudioContext | undefined;

/** Two soft notes made in the browser. No file to load and nothing for the CSP to block. */
export async function playChime(volume: number) {
  try {
    context ??= new AudioContext();
    // Browsers keep audio suspended until the first click. Then this resolves and the next chime is heard.
    if (context.state === 'suspended') await context.resume();
    const now = context.currentTime;
    [659.25, 987.77].forEach((frequency, i) => {
      const tone = context!.createOscillator();
      const gain = context!.createGain();
      const at = now + i * 0.11;
      tone.type = 'sine';
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.25 * volume, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
      tone.connect(gain).connect(context!.destination);
      tone.start(at);
      tone.stop(at + 0.5);
    });
  } catch (error) {
    console.error('Could not play the notification sound', error);
  }
}
