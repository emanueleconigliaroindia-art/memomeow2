import { GoogleGenAI, Type, File } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });

// Funzione per il controllo proattivo della validità della chiave API
export const checkApiHealth = async (): Promise<void> => {
  // Eseguiamo una chiamata molto leggera solo per verificare l'autenticazione.
  // Usiamo un modello veloce e un prompt minimo per ridurre al minimo i costi e la latenza.
  try {
    await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: 'test',
        config: {
            maxOutputTokens: 1, // Vogliamo solo sapere se la chiamata funziona, non ci interessa la risposta.
            thinkingConfig: { thinkingBudget: 0 } // Disabilitiamo il "thinking" per la massima velocità
        }
    });
  } catch (error) {
    // La chiamata fallirà per vari motivi, ma noi siamo interessati a quelli di autenticazione.
    // La funzione getApiErrorMessage in App.tsx interpreterà l'errore specifico.
    console.error("API Health Check Failed:", error);
    throw error;
  }
};

/**
 * Polls the Gemini API for the status of a file until it is active or fails.
 * @param fileName The name of the file to poll (e.g., 'files/123abc456def').
 * @returns The final file object once it's processed.
 */
const pollFileState = async (fileName: string): Promise<File> => {
  const MAX_POLLING_ATTEMPTS = 20; // Max wait time ~100 seconds
  const POLLING_INTERVAL_MS = 5000; // 5 seconds

  for (let i = 0; i < MAX_POLLING_ATTEMPTS; i++) {
    await new Promise(resolve => setTimeout(resolve, POLLING_INTERVAL_MS));
    
    try {
      const response = await ai.files.get({ name: fileName });
      const file = response.file;
      
      if (file.state === 'ACTIVE') {
        return file; // Success! File is ready.
      }
      if (file.state === 'FAILED') {
        throw new Error(`Il server non è riuscito a elaborare il file: ${fileName}.`);
      }
      // If 'PROCESSING', continue polling.
    } catch (error) {
      // If getting the file status fails (e.g., network error), stop polling and fail.
      console.error(`Errore durante il polling dello stato del file ${fileName}:`, error);
      throw new Error(`Impossibile verificare lo stato del file. Controlla la connessione e riprova.`);
    }
  }

  throw new Error(`L'elaborazione del file ha richiesto troppo tempo. Riprova con un file più piccolo o controlla lo stato del servizio Google AI.`);
};

// Helper function to extract a meaningful error message.
const parseFileUploadError = (error: any): string => {
    const fallbackMessage = "La risposta dell'API di caricamento del file non è valida o si è verificato un errore sconosciuto.";

    if (error && typeof error.message === 'string') {
        return error.message;
    }
    
    if (error && typeof error === 'object' && error.error && typeof error.error.message === 'string') {
        return error.error.message;
    }

    if (typeof error === 'string') {
        return error;
    }

    try {
        const str = JSON.stringify(error);
        if (str !== '{}') {
            return `Dettagli errore API: ${str}`;
        }
    } catch (e) {
        // Ignore stringify errors on circular objects etc.
    }
    
    return fallbackMessage;
};


/**
 * Uploads a file to the Gemini API for later processing.
 * This function has been rewritten for maximum robustness and clear error handling.
 * @param file The file to upload.
 * @returns The uploaded file object from the API, once it's 'ACTIVE'.
 */
export const uploadFile = async (file: globalThis.File): Promise<File> => {
  // Pre-flight check for the API key in the environment.
  // This is a common failure point in production vs. preview environments.
  if (!process.env.API_KEY || process.env.API_KEY.trim() === '') {
    throw new Error("API_KEY not found. La Chiave API non è stata trovata o è vuota nell'ambiente di questa applicazione. Assicurati che sia configurata correttamente per l'app pubblicata.");
  }

  try {
    const uploadRequest: {
      file: globalThis.File;
      displayName: string;
      mimeType?: string;
    } = {
      file,
      displayName: file.name,
    };

    if (file.type) {
      uploadRequest.mimeType = file.type;
    }
    
    const uploadResult = await ai.files.upload(uploadRequest);
    
    if (!uploadResult?.name) {
      console.error("Risposta non valida dall'upload API:", uploadResult);
      throw uploadResult; 
    }

    const initialFile = uploadResult;
    
    if (initialFile.state === 'ACTIVE') {
      return initialFile;
    }
    
    if (initialFile.state === 'PROCESSING') {
      return await pollFileState(initialFile.name);
    }
    
    throw new Error(`Il caricamento del file è fallito con stato: ${initialFile.state || 'sconosciuto'}`);

  } catch (error) {
    console.error("Processo di caricamento file fallito:", error);
    const userFriendlyMessage = parseFileUploadError(error);
    throw new Error(userFriendlyMessage);
  }
};


export const transcribeAudioStream = async (
    uploadedFile: File,
    sourceLanguage: string,
    duration: number
): Promise<AsyncGenerator<any>> => {
  // Use a reference to the uploaded file instead of inline data
  const audioPart = {
    fileData: {
      mimeType: uploadedFile.mimeType,
      fileUri: uploadedFile.uri, // The 'uri' property contains the URI for the file
    },
  };

  const formatDuration = (timeInSeconds: number): string => {
    if (isNaN(timeInSeconds) || timeInSeconds <= 0) {
      return '';
    }
    const totalSeconds = Math.floor(timeInSeconds);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  };

  const formattedDuration = formatDuration(duration);
  const durationConstraint = formattedDuration 
    ? `
    *   **Timestamp Boundary:** The total duration of this audio file is **${formattedDuration}**. Your generated timestamps **MUST NOT** exceed this total duration.`
    : '';

  const systemInstruction = `You are an expert academic transcription assistant. Your primary and only goal is to provide a complete and highly accurate transcription of the provided audio file.

**Core Task:**
Faithfully transcribe the audio lecture in its original language, which is **${sourceLanguage}**.

**Strict Transcription Rules:**

1.  **Audio is the ONLY Source:** Your entire output must be a direct transcription of the audio provided. Do not invent, imagine, or add any information not present in the audio. Do not summarize.
2.  **Word-for-Word Accuracy:** Transcribe the content verbatim. Capture every word, including technical terms and grammatical nuances, with the highest possible accuracy.
3.  **Original Language Only:** The entire transcription must be in **${sourceLanguage}**. Do not translate any part of it.
4.  **Timestamping for Structure (Crucial Rule):**
    *   **Format:** Insert timestamps in the strict format \`[hh:mm:ss]\`. Always use two digits for hours, minutes, and seconds. For example, a timestamp at 14 minutes and 38 seconds must be written as \`[00:14:38]\`, NOT \`[14:38:00]\`. A timestamp at 1 hour, 5 minutes, and 2 seconds must be \`[01:05:02]\`.
    *   **Accuracy:** The timestamp must correspond to the **exact moment** in the audio where the speaker begins discussing the new topic. Your primary goal is precision in both content and timing.
    *   **Sparsity:** Place timestamps VERY SPARINGLY. They should ONLY mark the beginning of a new major topic, a significant subject change, or a key structural transition. A long lecture might only need a few timestamps in total.
    *   **Avoid Over-timestamping:** Do NOT place a timestamp for every new paragraph or simply because a minute has passed.
    *   **Sequential Order:** Timestamps must be strictly sequential and increasing. Never output the same timestamp multiple times.${durationConstraint}
5.  **Clean & Professional Formatting:**
    *   Organize the text into logical paragraphs.
    *   Use correct punctuation and capitalization.
    *   If you genuinely cannot understand a word or short phrase, use \`[inaudible]\`. Use this sparingly.
6.  **Final Output:** The final output should only be the formatted transcription with timestamps. Do not include any introductory phrases, summaries, or comments from your side.`;

  const contents = {
    parts: [
      { text: `Please transcribe the following audio file according to the system instructions. The language is ${sourceLanguage}.` },
      audioPart
    ],
  };

  const config = { systemInstruction };

  const stream = await ai.models.generateContentStream({
    model: 'gemini-2.5-flash',
    contents: contents,
    config: config,
  });

  return stream;
};


export const translateTextStream = async (text: string, targetLanguage: string) => {
  const prompt = `You are an expert translator. Your task is to translate the provided text into ${targetLanguage}.

**Rules:**
1.  Translate accurately, preserving the original meaning and tone.
2.  Maintain the original paragraph structure. If the input has line breaks or paragraphs, your output should have them in the corresponding translated places.
3.  Do not add any commentary, explanations, or text that is not part of the translation itself.
4.  If the text contains tags like \`[inaudible]\`, \`[music]\`, or speaker labels, preserve these tags in the output.
5.  **Crucially, you must PRESERVE all timestamps (e.g., [hh:mm:ss]) exactly as they appear in the original text, placing them in the corresponding translated sentences.** The final translation should contain all original timestamps.

Translate the following text into **${targetLanguage}**:
---
${text}
---`;

  const stream = await ai.models.generateContentStream({
    model: 'gemini-2.5-flash',
    contents: prompt,
    config: {
      thinkingConfig: { thinkingBudget: 0 } // Accelerate translation start
    },
  });

  return stream;
};

export const enhanceTranscriptionStream = async (text: string, language: string) => {
  const systemInstruction = `You are a highly skilled academic editor. Your task is to transform a raw lecture transcript into a perfectly formatted, clean, and professional written document. The text is in **${language}**. Your goal is to make the spoken text read like a polished article or book chapter.

**Core Task: From Spoken Text to Written Document**
Convert the conversational, often messy, spoken style into a formal, clear written style, suitable for study materials.

**Example of Transformation:**
*   **Original Transcript:** "[00:15:32] So, uh, the next thing, you know, is the... the mitochondria, right? We talked about this... it's the powerhouse, the powerhouse of the cell."
*   **Enhanced Document:** "The next topic to be addressed is the mitochondria. As previously discussed, this organelle is known as the powerhouse of the cell."

**Mandatory Processing Steps:**

1.  **Remove All Transcription Artifacts:**
    *   **Crucially, you must remove all timestamps (e.g., \`[hh:mm:ss]\`).** The final output should not contain any.
    *   Remove any speaker labels (e.g., "Speaker 1:") or metadata tags (e.g., \`[inaudible]\`, \`[music]\`).

2.  **Eliminate Verbal Clutter:**
    *   Remove all filler words (e.g., "uhm," "ah," "like," "you know"), verbal tics, and false starts.
    *   Delete unintentional repetitions of words or phrases to improve clarity.

3.  **Correct and Refine Language:**
    *   Fix all grammatical mistakes, spelling errors, and typos.
    *   Implement perfect punctuation (periods, commas, capitalization) to create well-formed sentences. Re-structure run-on spoken sentences into distinct, logical written ones.

4.  **Improve Structure and Flow:**
    *   Organize the text into coherent paragraphs. A new paragraph should begin when there is a clear shift in topic or a new argument is introduced.
    *   Ensure smooth transitions between sentences and ideas, but do not add any new information.

**Critical Rules:**
*   **Preserve Core Meaning:** The academic meaning of the original transcript must be fully preserved. Do not add new concepts or remove critical information.
*   **No Summaries:** Do not summarize. The output should be a complete, edited version of the original text.
*   **Maintain Language:** The output must be entirely in **${language}**.
*   **Clean Output Only:** Your response must contain *only* the enhanced text. Do not include any introductory phrases like "Here is the enhanced document:" or any other commentary.`;

  const stream = await ai.models.generateContentStream({
    model: 'gemini-2.5-flash',
    contents: `Clean up the following transcription:\n\n${text}`,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingBudget: 0 } // Accelerate enhancement start
    },
  });

  return stream;
};

export const generateAcademicContent = async (transcript: string, language: string): Promise<string> => {
    // Rimuoviamo timestamp e altre etichette per non confondere l'AI che deve elaborare il contenuto.
    const cleanTranscript = transcript.replace(/\[\d{2}:\d{2}:\d{2}\]\s?/g, '').replace(/\[.*?\]\s?/g, '').replace(/Speaker \d+:\s?/g, '');

    const prompt = `Sei un professore universitario e un autore accademico esperto. Il tuo compito è trasformare la seguente trascrizione grezza di una lezione in un documento accademico completo, ben strutturato e approfondito, adatto a studenti universitari. L'intero output deve essere nella lingua: **${language}**.

Trascrizione della Lezione:
---
${cleanTranscript}
---

Segui queste istruzioni per generare il contenuto in formato JSON:
1.  **Lingua**: L'intero documento, inclusi titoli, contenuti e descrizioni, deve essere scritto in **${language}**.
2.  **Titolo**: Crea un titolo conciso e accademico per la lezione.
3.  **Introduzione**: Scrivi un paragrafo introduttivo che riassuma gli argomenti principali e gli obiettivi della lezione.
4.  **Sezioni**: Organizza il contenuto in sezioni logiche. Per ogni sezione:
    *   Crea un'intestazione (heading) chiara e descrittiva.
    *   **Sii Discorsivo e Approfondito**: Non limitarti a parafrasare la trascrizione. Il tuo compito è ESPANDERE SIGNIFICATIVAMENTE ogni concetto. Per ogni argomento trattato:
        *   Fornisci definizioni dettagliate e precise.
        *   Includi esempi pratici e concreti per illustrare i concetti.
        *   Aggiungi contesto storico, teorico o pratico che arricchisca la comprensione.
        *   Confronta e contrapponi idee correlate.
        *   L'obiettivo è trasformare un discorso parlato in un capitolo di un libro di testo. Il testo generato per ogni sezione deve essere molto più lungo e dettagliato del segmento di trascrizione corrispondente.
    *   Usa una prosa formale e accademica.
5.  **Conclusione**: Scrivi un paragrafo conclusivo che riassuma i punti chiave e offra spunti per ulteriori riflessioni o studi.
6.  **Stile**: Usa un linguaggio formale, chiaro e preciso. Evita un tono colloquiale.`;

    const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
            responseMimeType: "application/json",
            responseSchema: {
                type: Type.OBJECT,
                properties: {
                    title: { type: Type.STRING, description: "Titolo accademico della lezione." },
                    introduction: { type: Type.STRING, description: "Paragrafo introduttivo che riassuma gli obiettivi della lezione." },
                    sections: {
                        type: Type.ARRAY,
                        description: "Elenco delle sezioni della lezione.",
                        items: {
                            type: Type.OBJECT,
                            properties: {
                                heading: { type: Type.STRING, description: "Intestazione dellazione." },
                                content: {
                                    type: Type.ARRAY,
                                    description: "Paragrafi di contenuto per lazione, riscritti in stile accademico e approfonditi.",
                                    items: { type: Type.STRING }
                                }
                            },
                            required: ["heading", "content"]
                        }
                    },
                    conclusion: { type: Type.STRING, description: "Paragrafo conclusivo che riassuma i punti chiave." }
                },
                required: ["title", "introduction", "sections", "conclusion"]
            }
        }
    });

    return response.text;
};
