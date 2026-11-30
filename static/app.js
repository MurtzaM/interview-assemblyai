const status = document.querySelector("#status");
const errorMessage = document.querySelector("#error");

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
}

function clearError() {
  errorMessage.textContent = "";
  errorMessage.hidden = true;
}

if (document.body.dataset.page === "stt") {
  const startButton = document.querySelector("#start-button");
  const stopButton = document.querySelector("#stop-button");
  const transcript = document.querySelector("#transcript");
  let socket;
  let mediaStream;
  let audioContext;
  let processor;
  let finalTranscript = "";
  let partialTranscript = "";

  function renderTranscript() {
    transcript.textContent =
      finalTranscript + partialTranscript || "Your transcript will appear here.";
  }

  function stopAudio() {
    if (processor) {
      processor.disconnect();
      processor = null;
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((track) => track.stop());
      mediaStream = null;
    }
    if (audioContext) {
      audioContext.close();
      audioContext = null;
    }
  }

  function finish() {
    stopAudio();
    startButton.disabled = false;
    stopButton.disabled = true;
  }

  startButton.addEventListener("click", async () => {
    clearError();
    finalTranscript = "";
    partialTranscript = "";
    renderTranscript();
    startButton.disabled = true;
    status.textContent = "Requesting microphone access…";

    try {
      // Capture starts only after the user clicks; audio is sent to our backend,
      // which connects to AssemblyAI without exposing the API key to this page.
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(`${protocol}//${window.location.host}/ws/transcribe`);
      socket.binaryType = "arraybuffer";

      socket.onopen = async () => {
        try {
          audioContext = new AudioContext({ sampleRate: 16000 });
          await audioContext.resume();
          const source = audioContext.createMediaStreamSource(mediaStream);
          processor = audioContext.createScriptProcessor(4096, 1, 1);
          const silentOutput = audioContext.createGain();
          silentOutput.gain.value = 0;

          let resampleOffset = 0;
          processor.onaudioprocess = (event) => {
            if (socket.readyState !== WebSocket.OPEN) return;

            const input = event.inputBuffer.getChannelData(0);
            // AssemblyAI's session is configured for 16 kHz signed 16-bit PCM.
            const step = audioContext.sampleRate / 16000;
            const output = [];
            for (let position = resampleOffset; position < input.length; position += step) {
              const sample = input[Math.min(Math.floor(position), input.length - 1)];
              output.push(Math.max(-1, Math.min(1, sample)));
            }
            resampleOffset = (resampleOffset + output.length * step) - input.length;

            const pcm = new Int16Array(output.length);
            for (let index = 0; index < output.length; index += 1) {
              pcm[index] = output[index] < 0 ? output[index] * 0x8000 : output[index] * 0x7fff;
            }
            socket.send(pcm.buffer);
          };

          source.connect(processor);
          processor.connect(silentOutput);
          silentOutput.connect(audioContext.destination);
          stopButton.disabled = false;
          status.textContent = "Connecting to AssemblyAI…";
        } catch (error) {
          showError(`Could not start microphone audio: ${error.message}`);
          socket.close();
          finish();
        }
      };

      socket.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.type === "ready") {
          status.textContent = "Listening";
        } else if (message.type === "turn") {
          // Keep the latest partial turn separate until AssemblyAI marks it final.
          if (message.end_of_turn) {
            finalTranscript += `${message.text}\n`;
            partialTranscript = "";
          } else {
            partialTranscript = message.text;
          }
          renderTranscript();
        } else if (message.type === "error") {
          showError(message.message);
          status.textContent = "Error";
        }
      };

      socket.onerror = () => {
        if (errorMessage.hidden) {
          showError("Could not connect to the transcription service. Check the backend and API key.");
        }
        status.textContent = "Connection error";
      };

      socket.onclose = () => {
        finish();
        if (status.textContent === "Listening" || status.textContent.startsWith("Connecting")) {
          status.textContent = "Stopped";
        }
      };
    } catch (error) {
      finish();
      status.textContent = "Ready";
      showError(`Could not access the microphone: ${error.message}`);
    }
  });

  stopButton.addEventListener("click", () => {
    status.textContent = "Stopping…";
    stopAudio();
    if (socket && socket.readyState < WebSocket.CLOSING) {
      socket.close();
    } else {
      finish();
    }
  });
} else if (document.body.dataset.page === "tts") {
  const form = document.querySelector("#tts-form");
  const textInput = document.querySelector("#text");
  const generateButton = document.querySelector("#generate-button");
  const audio = document.querySelector("#audio");
  let audioUrl;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearError();
    audio.hidden = true;
    generateButton.disabled = true;
    status.textContent = "Generating…";

    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: textInput.value }),
      });

      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.detail || "Speech generation failed.");
      }

      const blob = await response.blob();
      // The backend returns WAV bytes from AssemblyAI; create a local URL for browser playback.
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioUrl = URL.createObjectURL(blob);
      audio.src = audioUrl;
      audio.hidden = false;
      status.textContent = "Speech ready";
    } catch (error) {
      status.textContent = "Error";
      showError(error.message);
    } finally {
      generateButton.disabled = false;
    }
  });
}
