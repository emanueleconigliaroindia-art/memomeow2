import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Header } from './components/Header';
import { FileUpload } from './components/FileUpload';
import { ResultDisplay } from './components/ResultDisplay';
import { LanguageSelector } from './components/LanguageSelector';
import { Spinner } from './components/Spinner';
import { ToggleSwitch } from './components/ToggleSwitch';
import { transcribeAudioStream, translateTextStream, generateAcademicContent, enhanceTranscriptionStream, checkApiHealth, uploadFile } from './services/geminiService';
import { generatePdf } from './services/pdfGenerator';
import { LANGUAGES, LANGUAGE_FLAGS } from './constants';
import { ProgressBar } from './components/ProgressBar';
import { AudioPreview, AudioPlayerActions } from './components/AudioPreview';
import { GripVerticalIcon } from './components/icons/GripVerticalIcon';
import { getAudioDuration } from './utils/audioUtils';
import { EmojiRainAnimation } from './components/EmojiRainAnimation';
import { VoiceRecorder } from './components/VoiceRecorder';

const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024; // 200MB

type View = 'setup' | 'results';

interface StagedFile {
  id: string;
  file: File;
  size: string;
  duration: number; // in seconds
  objectURL: string;
}

// Custom error classes for robust retry logic
class TimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TimeoutError';
  }
}

class LoopDetectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LoopDetectedError';
  }
}

// Helper function to calculate a dynamic timeout for transcription
const calculateTimeout = (bytes: number): number => {
    const megabytes = bytes / (1024 * 1024);
    // Heuristic: Gemini processes ~1 minute of audio in ~15 seconds.
    // 1MB of typical compressed audio is ~1 minute. So, 15 seconds per MB.
    const estimatedSeconds = Math.max(15, megabytes * 15); // Min 15s est.
    // Use a 3x safety factor for network latency and API variance.
    const timeoutSeconds = Math.ceil(estimatedSeconds * 3);
    // Set a minimum timeout of 60 seconds and a max of 10 minutes.
    return Math.min(600000, Math.max(60000, timeoutSeconds * 1000));
};

// Helper function to generate user-friendly API error messages
const getApiErrorMessage = (err: any): string => {
  const defaultMessage = "Si è verificato un errore inatteso durante l'elaborazione. Riprova.";

  let comprehensiveErrorString = '';
  try {
    if (err?.message) {
      comprehensiveErrorString = err.message.toLowerCase();
    } else {
      comprehensiveErrorString = JSON.stringify(err).toLowerCase();
    }
  } catch {
    comprehensiveErrorString = (err?.toString() || '').toLowerCase();
  }

  // Definitive fix for production environment issues.
  if (comprehensiveErrorString.includes('x-google-upload-url')) {
    let techDetails = "Nessun dettaglio tecnico aggiuntivo estratto.";
    if (typeof err === 'object' && err !== null) {
        try {
            const fullErrorString = JSON.stringify(err, Object.getOwnPropertyNames(err), 2);
            if (fullErrorString !== '{}') {
                techDetails = `Dettagli Tecnici: ${fullErrorString}`;
            }
        } catch {}
    }

    return `**DIAGNOSI: Problema di Permessi della Chiave API**

Miao! Questo errore si verifica quasi sempre nell'app pubblicata perché la Chiave API usata in produzione ha delle restrizioni di sicurezza che non sono presenti nell'ambiente di preview. L'app non ha il permesso di usare il "servizio di caricamento file" di Google.

${techDetails}

**GUIDA ALLA SOLUZIONE (in Google Cloud Console):**

1.  **Abilita l'API Corretta:**
    *   Cerca e seleziona **"Generative Language API"**.
    *   Assicurati che sia **"ABILITATA"** per questo progetto.

2.  **Controlla Restrizioni Chiave API (CAUSA PRINCIPALE):**
    *   Vai su "API e Servizi" > "Credenziali" e modifica la tua chiave di produzione.
    *   **Restrizioni Applicazione:** Se usi "Referrer HTTP", l'URL del tuo sito pubblico **DEVE** essere nella lista (es. \`https://la-tua-app.com/*\`). Un errore di battitura qui è la causa più comune.
    *   **Restrizioni API:** Per testare, prova a selezionare **"Non limitare la chiave"**. Se funziona, significa che devi aggiungere **"Generative Language API"** alla lista delle API permesse.

3.  **Verifica Fatturazione:**
    *   Un account di fatturazione attivo deve essere collegato al progetto.

Se il problema persiste dopo questi controlli, la causa potrebbe essere una policy più complessa a livello di organizzazione Google Cloud.`;
  }
  
  if (comprehensiveErrorString.includes('api_key') && comprehensiveErrorString.includes('not found')) {
      return "**DIAGNOSI: Chiave API Mancante**\n\nLa Chiave API (API_KEY) non è stata trovata o è vuota nell'ambiente di questa applicazione. Assicurati che sia configurata correttamente per l'app pubblicata, specialmente se stai usando servizi come Vercel, Netlify, o altri hosting.";
  }

  if (err?.error?.status === 'UNAUTHENTICATED' || err?.error?.code === 401 || comprehensiveErrorString.includes('authentication') || comprehensiveErrorString.includes('unauthenticated') || comprehensiveErrorString.includes('api key') || comprehensiveErrorString.includes('credentials')) {
    return "Errore di autenticazione. La chiave API potrebbe non essere valida o mancare. Controlla la configurazione dell'ambiente.";
  }
  if (err?.error?.status === 'RESOURCE_EXHAUSTED' || err?.error?.code === 429 || comprehensiveErrorString.includes('quota') || comprehensiveErrorString.includes('resource_exhausted')) {
    return "Quota API superata. Hai superato il limite di richieste. Controlla il tuo piano e i dettagli di fatturazione su Google AI Studio, attendi un po' e riprova.";
  }
  
  if (comprehensiveErrorString.includes('http status code: 0') || comprehensiveErrorString.includes('network') || comprehensiveErrorString.includes('failed to fetch')) {
    return "Errore di rete. La comunicazione con il server è fallita. Questo può accadere con una connessione instabile o se il file audio è molto grande. Per favore, controlla la tua connessione e prova un file più piccolo.";
  }
  
  if (comprehensiveErrorString.includes('audio')) {
    return "Si è verificato un problema con il file audio. Assicurati che sia un formato supportato e non sia corrotto.";
  }
  
  if (err?.error?.message) {
    return err.error.message;
  }
  if (err?.message) {
    return err.message;
  }

  return defaultMessage;
};

const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

const App: React.FC = () => {
  const [view, setView] = useState<View>('setup');
  const [sourceLanguage, setSourceLanguage] = useState<string>('Spanish');
  
  // States for streaming text with typewriter effect
  const [rawTranscription, setRawTranscription] = useState<string>('');
  const [transcription, setTranscription] = useState<string>('');
  const [rawTranslation, setRawTranslation] = useState<string>('');
  const [translation, setTranslation] = useState<string>('');

  const [audioSourceInfo, setAudioSourceInfo] = useState<string>('');
  const [transcribedAudioSource, setTranscribedAudioSource] = useState<{ url: string; duration: number } | null>(null);
  const transcribedAudioUrlRef = useRef<string | null>(null);
  const audioPlayerRef = useRef<AudioPlayerActions>(null);
  
  const [wantsTranslation, setWantsTranslation] = useState<boolean>(true);
  const [targetLanguage, setTargetLanguage] = useState<string>('Italiano');

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  
  // Recording state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingIntervalRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // PDF Generation state
  const [isGeneratingLessonOriginal, setIsGeneratingLessonOriginal] = useState<boolean>(false);
  const [isGeneratingLessonTranslated, setIsGeneratingLessonTranslated] = useState<boolean>(false);

  // Pasted/Uploaded transcript state
  const [pastedTranscript, setPastedTranscript] = useState<string>('');
  const [isFileReading, setIsFileReading] = useState<boolean>(false);
  const [fileUploadSuccessMessage, setFileUploadSuccessMessage] = useState<string>('');

  // Fullscreen modal state
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [fullscreenContent, setFullscreenContent] = useState<{ title: string; text: string } | null>(null);
  
  // New states for multiple file processing and enhancing
  const [isEnhancingOriginal, setIsEnhancingOriginal] = useState<boolean>(false);
  const [isEnhancingTranslated, setIsEnhancingTranslated] = useState<boolean>(false);
  const [isProcessingMultiple, setIsProcessingMultiple] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  
  // API Health State
  const [isApiReady, setIsApiReady] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isRetryingApiCheck, setIsRetryingApiCheck] = useState<boolean>(false);
  const [cooldown, setCooldown] = useState<number>(0);
  const cooldownIntervalRef = useRef<number | null>(null);

  // Staged files for queueing
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const dragItem = useRef<number | null>(null);
  const dragOverItem = useRef<number | null>(null);
  
  // Ref to keep track of staged files for proper cleanup on unmount
  const stagedFilesRef = useRef<StagedFile[]>([]);
  stagedFilesRef.current = stagedFiles;

  // Easter Egg State
  const [showEmojiRain, setShowEmojiRain] = useState(false);

  const handleCatClick = () => {
    setShowEmojiRain(true);
  };

  const handleAnimationEnd = () => {
    setShowEmojiRain(false);
  };

  // Cleanup object URLs on component unmount
  useEffect(() => {
    return () => {
        stagedFilesRef.current.forEach(sf => {
            if (sf.objectURL) URL.revokeObjectURL(sf.objectURL);
        });
    }
  }, []);

  // Typewriter effect for transcription
  useEffect(() => {
    const TYPING_INTERVAL_MS = 20;
    const CHARS_PER_INTERVAL = 10; 

    if (transcription.length === rawTranscription.length) {
        return;
    }

    const typingTimer = setTimeout(() => {
        const nextTextLength = Math.min(transcription.length + CHARS_PER_INTERVAL, rawTranscription.length);
        setTranscription(rawTranscription.substring(0, nextTextLength));
    }, TYPING_INTERVAL_MS);

    return () => clearTimeout(typingTimer);
  }, [rawTranscription, transcription]);

  // Typewriter effect for translation
  useEffect(() => {
      const TYPING_INTERVAL_MS = 20;
      const CHARS_PER_INTERVAL = 10;

      if (translation.length === rawTranslation.length) {
          return;
      }

      const typingTimer = setTimeout(() => {
          const nextTextLength = Math.min(translation.length + CHARS_PER_INTERVAL, rawTranslation.length);
          setTranslation(rawTranslation.substring(0, nextTextLength));
      }, TYPING_INTERVAL_MS);

      return () => clearTimeout(typingTimer);
  }, [rawTranslation, translation]);


  const startCooldown = () => {
    if (cooldownIntervalRef.current) {
        clearInterval(cooldownIntervalRef.current);
    }
    let secondsLeft = 5;
    setCooldown(secondsLeft);
    cooldownIntervalRef.current = window.setInterval(() => {
        secondsLeft -= 1;
        setCooldown(secondsLeft);
        if (secondsLeft <= 0) {
            if (cooldownIntervalRef.current) {
                clearInterval(cooldownIntervalRef.current);
                cooldownIntervalRef.current = null;
            }
        }
    }, 1000);
  };

  // API Health Check on startup, wrapped in useCallback for stability
  const verifyApi = useCallback(async () => {
    setIsRetryingApiCheck(true);
    setApiError(null); // Clear previous error before retrying
    try {
      await checkApiHealth();
      setIsApiReady(true);
    } catch (err) {
      const errorMessage = getApiErrorMessage(err);
      setApiError(errorMessage);
      setIsApiReady(false);
      if (err?.error?.status === 'RESOURCE_EXHAUSTED' || err?.error?.code === 429) {
        startCooldown();
      }
    } finally {
      setIsRetryingApiCheck(false);
    }
  }, []);

  useEffect(() => {
    verifyApi();
    return () => {
        if (cooldownIntervalRef.current) {
            clearInterval(cooldownIntervalRef.current);
        }
    }
  }, [verifyApi]); // Run once on mount since verifyApi is stable


  const cleanupRecording = useCallback(() => {
      if (recordingIntervalRef.current) {
          clearInterval(recordingIntervalRef.current);
          recordingIntervalRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
      }
      mediaRecorderRef.current = null;
      audioChunksRef.current = [];
      setIsRecording(false);
      setRecordingTime(0);
  }, []);

  useEffect(() => {
    return () => {
      cleanupRecording();
    };
  }, [cleanupRecording]);

  const transcribeAudioUnit = useCallback(async (
    audioFile: File,
    lang: string,
    duration: number
  ): Promise<string> => {
    // 1. Upload the file first for robustness
    setStatusMessage(`Caricamento di "${audioFile.name}"... Questo potrebbe richiedere tempo.`);
    const uploadedFile = await uploadFile(audioFile);

    if (!uploadedFile?.uri) {
      throw new Error("Caricamento del file fallito o risposta API non valida. Impossibile procedere con la trascrizione.");
    }

    // 2. Proceed with transcription using the uploaded file reference
    const MAX_RETRIES = 3;
    let lastError: any = null;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        let timeoutId: number;
        try {
            if (attempt > 1) {
                await new Promise(res => setTimeout(res, 1500)); // Wait before retrying
            }
            
            const transcriptionPromise = new Promise<string>(async (resolve, reject) => {
              try {
                const stream = await transcribeAudioStream(
                    uploadedFile, lang, duration
                );

                let transcriptionResult = '';
                // Use a shorter sequence length but check for 3 repetitions to avoid false positives.
                const REPETITION_SEQUENCE_LENGTH = 50; // Approx. 8-10 words
                const TOTAL_BUFFER_SIZE = REPETITION_SEQUENCE_LENGTH * 3;
                let repetitionCheckBuffer = '';

                for await (const chunk of stream) {
                    const textChunk = chunk.text;
                    if (textChunk) {
                        transcriptionResult += textChunk;
                        repetitionCheckBuffer += textChunk;

                        // Keep the buffer at a manageable size (sliding window)
                        if (repetitionCheckBuffer.length > TOTAL_BUFFER_SIZE) {
                            repetitionCheckBuffer = repetitionCheckBuffer.substring(repetitionCheckBuffer.length - TOTAL_BUFFER_SIZE);
                        }
                        
                        // Check for 3 consecutive, identical sequences. This is a very strong signal of a loop.
                        if (repetitionCheckBuffer.length >= TOTAL_BUFFER_SIZE) {
                            const seq1 = repetitionCheckBuffer.substring(repetitionCheckBuffer.length - REPETITION_SEQUENCE_LENGTH);
                            const seq2 = repetitionCheckBuffer.substring(repetitionCheckBuffer.length - REPETITION_SEQUENCE_LENGTH * 2, repetitionCheckBuffer.length - REPETITION_SEQUENCE_LENGTH);
                            const seq3 = repetitionCheckBuffer.substring(repetitionCheckBuffer.length - REPETITION_SEQUENCE_LENGTH * 3, repetitionCheckBuffer.length - REPETITION_SEQUENCE_LENGTH * 2);
                            
                            // Ensure the sequence is not just whitespace and is meaningful before flagging.
                            if (seq1.trim().length > 10 && seq1 === seq2 && seq2 === seq3) {
                                 console.warn(`Loop detected with 3x repetition.`);
                                 reject(new LoopDetectedError("Loop detected in transcription stream."));
                                 return; // Stop processing this stream
                            }
                        }
                    }
                }
                resolve(transcriptionResult);
              } catch(e) {
                reject(e);
              }
            });

            const timeoutDuration = calculateTimeout(audioFile.size);
            const timeoutPromise = new Promise<string>((_, reject) => {
                timeoutId = window.setTimeout(() => {
                    reject(new TimeoutError(`Transcription timed out after ${timeoutDuration / 1000}s.`));
                }, timeoutDuration);
            });

            const result = await Promise.race([transcriptionPromise, timeoutPromise]);
            clearTimeout(timeoutId!);
            return result; // Success

        } catch (err: any) {
            clearTimeout(timeoutId!); 
            lastError = err;

            let retryReason = "";
            if (err instanceof LoopDetectedError) {
                retryReason = "di una ripetizione";
                console.warn(`Attempt ${attempt} failed due to AI loop.`);
            } else if (err instanceof TimeoutError) {
                retryReason = "di un timeout";
                console.warn(`Attempt ${attempt} failed due to timeout.`);
            } else {
                throw err; // Not a retryable error, fail immediately
            }

            if (attempt < MAX_RETRIES) {
                const status = `(tentativo ${attempt + 1}/${MAX_RETRIES})`;
                setStatusMessage(`Rilevato un problema ${retryReason}. Riprovo la trascrizione ${status}...`);
            }
        }
    }
    
    const finalErrorMessage = lastError instanceof TimeoutError 
      ? "La trascrizione sta impiegando troppo tempo. Riprova più tardi."
      : `Trascrizione fallita dopo ${MAX_RETRIES} tentativi a causa di ripetizioni.`;

    throw new Error(`${finalErrorMessage} Dettagli: ${getApiErrorMessage(lastError)}`);
  }, []);

  const cleanupTranscribedAudio = () => {
    if (transcribedAudioUrlRef.current) {
        URL.revokeObjectURL(transcribedAudioUrlRef.current);
        transcribedAudioUrlRef.current = null;
    }
    setTranscribedAudioSource(null);
  };

  const handleTranscription = async (audioSource: File | Blob, sourceName: string, lang: string) => {
    cleanupTranscribedAudio();
    setView('results');
    setIsLoading(true);
    setRawTranscription('');
    setTranscription('');
    setRawTranslation('');
    setTranslation('');
    setAudioSourceInfo(sourceName);
    setError(null);

    const audioFile = audioSource instanceof File ? audioSource : new File([audioSource], "recording.webm", { type: "audio/webm" });
    
    let audioDuration = 0;
    // Set up the new audio source for the player
    try {
        const objectURL = URL.createObjectURL(audioFile);
        transcribedAudioUrlRef.current = objectURL;
        const duration = await getAudioDuration(audioFile);
        audioDuration = duration;
        setTranscribedAudioSource({ url: objectURL, duration });
    } catch (err) {
        console.error("Error creating audio source for player:", err);
    }

    try {
      setStatusMessage('Trascrizione in corso... MemoMeow è in ascolto! 😼');
      const transcriptionResult = await transcribeAudioUnit(audioFile, lang, audioDuration);
      let fullTranscriptionText = transcriptionResult;
      setRawTranscription(fullTranscriptionText);
      
      if (wantsTranslation) {
        if (!fullTranscriptionText.trim()) {
          setRawTranslation("La trascrizione originale è vuota, impossibile tradurre.");
        } else {
          setIsTranslating(true);
          setStatusMessage('MemoMeow sta traducendo il testo... 📖');
          try {
            let fullTranslationText = '';
            const translationStream = await translateTextStream(fullTranscriptionText.trim(), targetLanguage);
            for await (const chunk of translationStream) {
              const text = chunk.text;
              if (text) {
                fullTranslationText += text;
                setRawTranslation(fullTranslationText);
              }
            }
            setRawTranslation(fullTranslationText.trim());
          } catch (translationError) {
            console.error("Translation Error:", translationError);
            setError(getApiErrorMessage(translationError));
            setRawTranslation(rawTranslation + "\n\n[Errore durante la traduzione.]");
          }
        }
      }

      setStatusMessage(wantsTranslation ? 'Trascrizione e Traduzione completate!' : 'Trascrizione completata!');
      setRawTranscription(fullTranscriptionText.trim());
      
    } catch (err: any) {
      console.error("Transcription Error:", err);
      setError(getApiErrorMessage(err));
    } finally {
      setIsLoading(false);
      setIsTranslating(false);
      setStatusMessage('');
    }
  };

  const handleMultipleFilesTranscription = async (files: File[], lang: string) => {
    cleanupTranscribedAudio(); // No audio player for multiple files
    setView('results');
    setIsProcessingMultiple(true);
    setProgress(0);
    setIsLoading(true);
    setRawTranscription('');
    setTranscription('');
    setRawTranslation('');
    setTranslation('');
    setAudioSourceInfo(`${files.length} file${files.length > 1 ? 's' : ''} caricato${files.length > 1 ? 'i' : ''}`);
    setError(null);
    
    let concatenatedTranscription = '';
    let concatenatedTranslation = '';

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        
        const fileHeader = `--- Trascrizione di: ${file.name} ---\n\n`;
        concatenatedTranscription += fileHeader;
        setRawTranscription(concatenatedTranscription);

        setStatusMessage(`Trascrizione file ${i + 1} di ${files.length}: ${file.name}... 😼`);
        
        const duration = await getAudioDuration(file).catch(err => {
            console.error(`Impossibile ottenere la durata per ${file.name}, usando 0.`, err);
            return 0;
        });
        
        const currentFileTranscription = await transcribeAudioUnit(file, lang, duration);
        
        concatenatedTranscription += currentFileTranscription + '\n\n';
        setRawTranscription(concatenatedTranscription);

        if (wantsTranslation && currentFileTranscription.trim()) {
          setIsTranslating(true);
          const translationHeader = `--- Traduzione di: ${file.name} ---\n\n`;
          concatenatedTranslation += translationHeader;
          setRawTranslation(concatenatedTranslation);

          setStatusMessage(`Traduzione file ${i + 1}/${files.length}: ${file.name}... 📖`);
          try {
              const translationStream = await translateTextStream(currentFileTranscription.trim(), targetLanguage);
              for await (const chunk of translationStream) {
                  const text = chunk.text;
                  if(text) {
                      concatenatedTranslation += text;
                      setRawTranslation(concatenatedTranslation);
                  }
              }
              concatenatedTranslation += '\n\n';
              setRawTranslation(concatenatedTranslation);
          } catch (translationError) {
              console.error(`Translation Error for file ${file.name}:`, translationError);
              const errorMsg = `\n[Errore durante la traduzione di ${file.name}]\n\n`;
              concatenatedTranslation += errorMsg;
              setRawTranslation(concatenatedTranslation);
          }
        }

        setProgress(((i + 1) / files.length) * 100);
      }
      
      setStatusMessage(wantsTranslation ? 'Trascrizione e Traduzione completate!' : 'Trascrizione di tutti i file completata!');

    } catch (err: any) {
      console.error("Transcription Error:", err);
      setError(getApiErrorMessage(err));
    } finally {
      setIsLoading(false);
      setIsTranslating(false);
      setStatusMessage('');
      setIsProcessingMultiple(false);
    }
  };

  const handleFiles = async (files: File[]) => {
      if (files.length === 0) return;
      
      const uniqueNewFiles = files.filter(
        (newFile) => !stagedFiles.some((stagedFile) => stagedFile.file.name === newFile.name && stagedFile.file.size === newFile.size && stagedFile.file.lastModified === newFile.lastModified)
      );

      if (uniqueNewFiles.length < files.length) {
          alert("Alcuni file duplicati sono stati ignorati.");
      }

      if (uniqueNewFiles.length > 0) {
        const newStagedFilePromises = uniqueNewFiles.map(async (file) => {
          try {
            if (file.size > MAX_FILE_SIZE_BYTES) {
              alert(`Il file "${file.name}" (${formatFileSize(file.size)}) supera il limite massimo di 200 MB e non sarà aggiunto alla coda.`);
              return null;
            }
            const objectURL = URL.createObjectURL(file);
            const duration = await getAudioDuration(file);
            return {
              id: `${file.name}-${file.lastModified}-${file.size}-${Math.random()}`,
              file: file,
              size: formatFileSize(file.size),
              duration: duration,
              objectURL: objectURL,
            };
          } catch (error) {
            console.error(`Impossibile elaborare il file ${file.name}:`, error);
            alert(`Impossibile elaborare il file "${file.name}". Potrebbe essere corrotto o in un formato non supportato.`);
            return null;
          }
        });

        const resolvedFiles = (await Promise.all(newStagedFilePromises)).filter(Boolean) as StagedFile[];
        setStagedFiles(current => [...current, ...resolvedFiles]);
      }
  };

  const handleStartProcessing = () => {
    if (stagedFiles.length === 0) return;
    
    const filesToProcess = stagedFiles.map(sf => sf.file);

    if (filesToProcess.length === 1) {
        handleTranscription(filesToProcess[0], filesToProcess[0].name, sourceLanguage);
    } else {
        handleMultipleFilesTranscription(filesToProcess, sourceLanguage);
    }
    stagedFiles.forEach(sf => URL.revokeObjectURL(sf.objectURL));
    setStagedFiles([]);
  };

  const handleRemoveStagedFile = (idToRemove: string) => {
    const fileToRemove = stagedFiles.find(sf => sf.id === idToRemove);
    if (fileToRemove) {
      URL.revokeObjectURL(fileToRemove.objectURL);
    }
    setStagedFiles(current => current.filter((sf) => sf.id !== idToRemove));
  };
  
  const handleClearQueue = () => {
    stagedFiles.forEach(sf => URL.revokeObjectURL(sf.objectURL));
    setStagedFiles([]);
  };

  const handleDragSort = () => {
      if (dragItem.current === null || dragOverItem.current === null) return;
      if (dragItem.current === dragOverItem.current) return;
      
      const newStagedFiles = [...stagedFiles];
      const draggedItemContent = newStagedFiles.splice(dragItem.current, 1)[0];
      newStagedFiles.splice(dragOverItem.current, 0, draggedItemContent);
      
      dragItem.current = null;
      dragOverItem.current = null;
      
      setStagedFiles(newStagedFiles);
  };

  const handleEnhanceOriginal = async () => {
    if (!transcription) return;

    setIsEnhancingOriginal(true);
    setError(null);
    const originalText = transcription;
    setStatusMessage('MemoMeow sta lucidando la trascrizione... 🪄');

    try {
      const stream = await enhanceTranscriptionStream(transcription, sourceLanguage);
      let enhancedText = '';
      setRawTranscription(''); 
      setTranscription(''); 
      for await (const chunk of stream) {
        const text = chunk.text;
        if (text) {
          enhancedText += text;
          setRawTranscription(enhancedText);
        }
      }
    } catch (err: any) {
      console.error("Enhancement Error:", err);
      setError(getApiErrorMessage(err));
      setRawTranscription(originalText);
      setTranscription(originalText);
    } finally {
      setIsEnhancingOriginal(false);
      setStatusMessage('');
    }
  };

  const handleEnhanceTranslated = async () => {
    if (!translation) return;

    setIsEnhancingTranslated(true);
    setError(null);
    const originalText = translation;
    setStatusMessage('MemoMeow sta lucidando la traduzione... 🪄');

    try {
      const stream = await enhanceTranscriptionStream(translation, targetLanguage);
      let enhancedText = '';
      setRawTranslation(''); 
      setTranslation(''); 
      for await (const chunk of stream) {
        const text = chunk.text;
        if (text) {
          enhancedText += text;
          setRawTranslation(enhancedText);
        }
      }
    } catch (err: any) {
      console.error("Enhancement Error:", err);
      setError(getApiErrorMessage(err));
      setRawTranslation(originalText);
      setTranslation(originalText);
    } finally {
      setIsEnhancingTranslated(false);
      setStatusMessage('');
    }
  };

  const startRecording = async () => {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorderRef.current = new MediaRecorder(stream, { mimeType: 'audio/webm' });
        audioChunksRef.current = [];

        mediaRecorderRef.current.ondataavailable = (event) => {
            audioChunksRef.current.push(event.data);
        };

        mediaRecorderRef.current.onstop = () => {
            const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
            handleTranscription(audioBlob, 'Registrazione Live', sourceLanguage);
            stream.getTracks().forEach(track => track.stop());
        };

        mediaRecorderRef.current.start();
        setIsRecording(true);
        recordingIntervalRef.current = window.setInterval(() => {
            setRecordingTime(prev => prev + 1);
        }, 1000);

    } catch (err) {
        console.error("Error starting recording:", err);
        setError("Impossibile accedere al microfono. Controlla le autorizzazioni del browser.");
    }
  };

  const stopRecording = () => {
      if (mediaRecorderRef.current) {
        mediaRecorderRef.current.stop();
      }
      cleanupRecording();
  };
  
  const handleGenerateLesson = async (
    text: string, 
    language: string, 
    setIsLoadingState: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    if (!text) return;

    setIsLoadingState(true);
    setError(null);
    
    const pdfTab = window.open('', '_blank');
    if (!pdfTab) {
        setError("Impossibile aprire una nuova scheda. Disattiva il blocco pop-up per questo sito e riprova.");
        setIsLoadingState(false);
        return;
    }
    pdfTab.document.write(`<html><head><title>Generazione Lezione in corso...</title><style>@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;600;700&display=swap');body{font-family:'Poppins',sans-serif;display:flex;justify-content:center;align-items:center;height:100vh;margin:0;background-color:#f8fafc;color:#1e293b;}.container{text-align:center;padding:2rem;}.cat-icon{font-size:5rem;animation:pulse 2s infinite ease-in-out;}.message{font-size:1.25rem;font-weight:600;color:#4338ca;margin-top:1.5rem;}.sub-message{font-size:1rem;color:#64748b;margin-top:0.5rem;}@keyframes pulse{0%{transform:scale(1);}50%{transform:scale(1.1);}100%{transform:scale(1);}}</style></head><body><div class="container"><div class="cat-icon">✍️🐱</div><p class="message">MemoMeow sta scrivendo la tua lezione...</p><p class="sub-message">Un attimo di pazienza, la magia dell'IA è al lavoro!</p></div></body></html>`);

    try {
        const jsonString = await generateAcademicContent(text, language);
        
        let cleanJsonString = jsonString.trim();
        const firstBrace = cleanJsonString.indexOf('{');
        const lastBrace = cleanJsonString.lastIndexOf('}');

        if (firstBrace !== -1 && lastBrace > firstBrace) {
            cleanJsonString = cleanJsonString.substring(firstBrace, lastBrace + 1);
        } else {
            const jsonMatch = cleanJsonString.match(/```(json)?\s*([\s\S]*?)\s*```/);
            if (jsonMatch && jsonMatch[2]) {
                cleanJsonString = jsonMatch[2].trim();
            }
        }

        const academicData = JSON.parse(cleanJsonString);
        generatePdf(academicData, pdfTab);
    } catch (err: any) {
        console.error("Error generating lesson:", err);
        const userMessage = getApiErrorMessage(err);
        if (pdfTab) {
          pdfTab.document.write(`<html><body><h2>Miao! C'è stato un errore!</h2><p>Impossibile generare il PDF. Chiudi questa scheda e riprova.</p><p>Dettagli: ${userMessage}</p></body></html>`);
        }
        setError(userMessage);
    } finally {
        setIsLoadingState(false);
    }
  };

  const openFullscreen = (title: string, text: string) => {
      setFullscreenContent({ title, text });
      setIsFullscreen(true);
  };
  
  const handleTextFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setIsFileReading(true);
      setFileUploadSuccessMessage('');
      setError(null);

      setTimeout(() => {
        const reader = new FileReader();
        reader.onload = (event) => {
          setPastedTranscript(event.target?.result as string);
          setFileUploadSuccessMessage(`File "${file.name}" caricato con successo! 🎉`);
          setTimeout(() => setFileUploadSuccessMessage(''), 3000);
        };
        reader.onerror = () => {
          setError('Impossibile leggere il file. Riprova.');
        };
        reader.onloadend = () => {
          setIsFileReading(false);
        };
        reader.readAsText(file);
      }, 500);
    }
    e.target.value = '';
  };

  const handleStartWithPastedText = async () => {
      cleanupTranscribedAudio(); // No audio player for pasted text
      if (!pastedTranscript.trim()) {
          setError("Il campo della trascrizione non può essere vuoto.");
          return;
      }
      setError(null);
      setRawTranscription(pastedTranscript);
      setTranscription(pastedTranscript);
      setRawTranslation('');
      setTranslation('');
      setAudioSourceInfo('Trascrizione Incollata');
      setView('results');

      if (wantsTranslation) {
        setIsTranslating(true);
        setStatusMessage('MemoMeow sta traducendo il testo... 📖');
        try {
            const translationStream = await translateTextStream(pastedTranscript, targetLanguage);
            let translatedText = '';
            for await (const chunk of translationStream) {
                 const text = chunk.text;
                 if(text) {
                    translatedText += text;
                    setRawTranslation(translatedText);
                }
            }
        } catch (err: any) {
             console.error("Translation Error:", err);
             setError(getApiErrorMessage(err));
        } finally {
            setIsTranslating(false);
            setStatusMessage('');
        }
      }
  };
  
  const handleTimestampClick = (seconds: number) => {
    audioPlayerRef.current?.seekAndPlay(seconds);
  };

  const resetApp = () => {
    setView('setup');
    setRawTranscription('');
    setTranscription('');
    setRawTranslation('');
    setTranslation('');
    setAudioSourceInfo('');
    setTargetLanguage('Italiano');
    setSourceLanguage('Spanish');
    setWantsTranslation(true);
    setIsLoading(false);
    setIsTranslating(false);
    setStatusMessage('');
    setError(null);
    setPastedTranscript('');
    cleanupRecording();
    cleanupTranscribedAudio();
    setIsEnhancingOriginal(false);
    setIsEnhancingTranslated(false);
    setIsProcessingMultiple(false);
    setProgress(0);
    
    // Make sure to clean up any remaining object URLs
    stagedFiles.forEach(sf => URL.revokeObjectURL(sf.objectURL));
    setStagedFiles([]);
  };

  const renderSetup = () => {
    const isUiDisabled = isLoading || isRecording || isFileReading || stagedFiles.length > 0;

    return (
      <fieldset disabled={isLoading || isFileReading} className="animate-fade-in">
          <div className="text-center mb-12">
              <h2 className="text-4xl sm:text-5xl font-extrabold text-textPrimary mb-3">Ciao, sono MemoMeow 🐱</h2>
              <p className="text-textSecondary text-lg max-w-3xl mx-auto">Sono il tuo assistente accademico personale. Trasformo le lunghe lezioni universitarie in appunti chiari e traduzioni precise. Non perdere mai più un concetto importante!</p>
              <p className="text-textSecondary/80 text-md mt-4 max-w-3xl mx-auto italic">
                Questo strumento è stato creato con impegno e amore da Emanuele per aiutarti nel tuo percorso di studi. 💜
              </p>
          </div>

          <div className="space-y-6 max-w-lg mx-auto bg-surface p-6 sm:p-8 rounded-2xl border border-border shadow-sm">
            <div>
              <h3 className="text-xl font-bold text-textPrimary text-center mb-6">1. Configura la Trascrizione</h3>
              <div className="space-y-6">
                <LanguageSelector
                    id="source-language-selector"
                    label="Lingua dell'audio"
                    languages={LANGUAGES}
                    selectedLanguage={sourceLanguage}
                    onLanguageChange={setSourceLanguage}
                    disabled={isUiDisabled}
                />
                
                <div className="pt-4 border-t border-border">
                    <ToggleSwitch
                        label="Vuoi anche la traduzione?"
                        enabled={wantsTranslation}
                        setEnabled={setWantsTranslation}
                    />
                    {wantsTranslation && (
                        <div className="mt-6 animate-fade-in">
                            <LanguageSelector
                                id="target-language-selector"
                                label="Traduci in"
                                languages={LANGUAGES}
                                selectedLanguage={targetLanguage}
                                onLanguageChange={setTargetLanguage}
                                disabled={isUiDisabled}
                            />
                        </div>
                    )}
                </div>
              </div>
            </div>
          </div>
          
          <div className="mt-10 text-center max-w-lg mx-auto">
              <h3 className="text-xl font-bold text-textPrimary mb-6">2. Carica o Registra</h3>
              <div className="flex flex-col sm:flex-row gap-4 justify-center">
                  <FileUpload onFileSelect={handleFiles} disabled={isUiDisabled || isRecording} />
                  <VoiceRecorder 
                    isRecording={isRecording}
                    recordingTime={recordingTime}
                    onStart={startRecording}
                    onStop={stopRecording}
                    disabled={isUiDisabled}
                  />
              </div>
          </div>

          {stagedFiles.length > 0 && (
            <div className="mt-10 max-w-lg mx-auto animate-fade-in">
              <div className="bg-surface p-6 sm:p-8 rounded-2xl border border-border shadow-sm">
                <div className="flex justify-between items-center mb-4">
                  <h3 className="text-xl font-bold text-textPrimary">Coda di Elaborazione ({stagedFiles.length})</h3>
                  <button onClick={handleClearQueue} className="text-sm font-semibold text-textSecondary hover:text-primary transition-colors">Svuota Coda</button>
                </div>
                <p className="text-textSecondary mb-4 text-sm">Trascina i file per riordinarli. L'elaborazione seguirà questo ordine.</p>
                <ul className="space-y-3 max-h-[22rem] overflow-y-auto pr-2 -mr-2">
                  {stagedFiles.map((stagedFile, index) => (
                    <li
                      key={stagedFile.id}
                      draggable
                      onDragStart={() => (dragItem.current = index)}
                      onDragEnter={() => (dragOverItem.current = index)}
                      onDragEnd={handleDragSort}
                      onDragOver={(e) => e.preventDefault()}
                      className="flex items-center p-3 bg-slate-50 rounded-xl border border-border cursor-grab active:cursor-grabbing active:shadow-lg transition-shadow group"
                    >
                      <div className="text-slate-400 group-hover:text-slate-500 mr-3" title="Trascina per riordinare">
                        <GripVerticalIcon />
                      </div>
                      <div className="flex-grow overflow-hidden">
                        <p className="truncate text-textPrimary font-semibold text-sm mb-2" title={stagedFile.file.name}>
                          {stagedFile.file.name}
                        </p>
                         <AudioPreview src={stagedFile.objectURL} duration={stagedFile.duration} />
                      </div>
                      <button
                        onClick={() => handleRemoveStagedFile(stagedFile.id)}
                        className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-100 rounded-full flex-shrink-0 ml-2 opacity-0 group-hover:opacity-100 transition-opacity"
                        aria-label={`Rimuovi ${stagedFile.file.name}`}
                        title={`Rimuovi ${stagedFile.file.name}`}
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                          <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mt-6">
                  <button
                    onClick={handleStartProcessing}
                    disabled={isLoading}
                    className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 border border-transparent text-base font-bold rounded-full text-white bg-primary hover:bg-primary-dark disabled:bg-slate-400 transition-all"
                  >
                    Avvia Trascrizione di {stagedFiles.length} file
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="my-12 text-center text-2xl text-textSecondary/50">🐾</div>
          
          <div className="bg-surface p-6 sm:p-8 rounded-2xl border border-border shadow-sm max-w-lg mx-auto">
            <fieldset disabled={isUiDisabled}>
              <div className="text-center mb-6">
                  <h2 className="text-xl font-extrabold text-textPrimary">Hai già una trascrizione?</h2>
                  <p className="text-textSecondary mt-1">Incolla il testo qui sotto o carica un file .txt per iniziare.</p>
              </div>
              <textarea
                  className="w-full h-40 p-4 border border-border rounded-xl focus:ring-primary focus:border-primary transition bg-background/50 text-textPrimary placeholder-textSecondary/70 disabled:opacity-50"
                  placeholder="Incolla qui la tua trascrizione..."
                  value={pastedTranscript}
                  onChange={(e) => setPastedTranscript(e.target.value)}
              />
              <div className="mt-4 flex flex-col sm:flex-row gap-4 justify-center">
                  <input type="file" id="text-upload" className="hidden" accept=".txt" onChange={handleTextFileUpload} />
                  <label htmlFor="text-upload" className={`flex-1 inline-flex items-center justify-center gap-2 px-6 py-3 border border-border text-base font-bold rounded-full text-primary bg-primary/10 hover:bg-primary/20 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary transition-all ${isUiDisabled || isLoading || isFileReading ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
                      {isFileReading ? (
                          <>
                              <Spinner size="small" />
                              <span className="ml-2">In lettura...</span>
                          </>
                      ) : (
                        "Carica File .txt"
                      )}
                  </label>
                  <button onClick={handleStartWithPastedText} disabled={!pastedTranscript.trim()} className="flex-1 inline-flex items-center justify-center gap-2 px-6 py-3 border border-transparent text-base font-bold rounded-full text-white bg-primary hover:bg-primary-dark disabled:bg-slate-400 disabled:cursor-not-allowed transition-all">
                      Elabora Trascrizione
                  </button>
              </div>
              {fileUploadSuccessMessage && (
                <p className="text-center text-green-600 mt-4 animate-fade-in">{fileUploadSuccessMessage}</p>
              )}
            </fieldset>
          </div>
      </fieldset>
    );
  };

  const renderResults = () => (
    <div className="animate-fade-in">
      <div className="flex justify-between items-center mb-6 flex-wrap gap-4">
        <div>
          <h2 className="text-3xl font-bold text-textPrimary">I Tuoi Risultati</h2>
          <p className="text-textSecondary">Origine: <span className="font-semibold text-textPrimary">{audioSourceInfo}</span></p>
        </div>
        <button
          onClick={resetApp}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 border border-border text-base font-bold rounded-full text-primary bg-primary/10 hover:bg-primary/20 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary transition-all"
        >
          &#8592; Nuova Trascrizione
        </button>
      </div>

      {error && (
        <div className="bg-red-100 border-l-4 border-red-500 text-red-700 p-4 rounded-lg mb-6" role="alert">
          <p className="font-bold">Oops! Qualcosa è andato storto...</p>
          <p className="whitespace-pre-wrap">{error}</p>
        </div>
      )}
      
      {isProcessingMultiple && !error && (
         <div className="bg-primary/5 p-4 rounded-2xl mb-6">
            <p className="text-lg font-semibold text-primary text-center mb-3">{statusMessage}</p>
            <ProgressBar progress={progress} />
            <p className="text-center text-sm text-primary/80 mt-2">Progresso trascrizione: {Math.round(progress)}%</p>
        </div>
      )}

      {(isLoading || isTranslating || isEnhancingOriginal || isEnhancingTranslated) && !isProcessingMultiple && !error && (
        <div className="flex items-center justify-center gap-4 bg-slate-100 p-4 rounded-xl mb-6">
          <Spinner />
          <p className="text-lg font-semibold text-textPrimary">{statusMessage}</p>
        </div>
      )}

      {transcribedAudioSource && (
          <div className="mb-6 bg-surface p-4 rounded-2xl shadow-sm border border-border">
              <AudioPreview
                  ref={audioPlayerRef}
                  src={transcribedAudioSource.url}
                  duration={transcribedAudioSource.duration}
              />
          </div>
      )}

      <div className={`grid grid-cols-1 ${wantsTranslation ? 'lg:grid-cols-2' : ''} gap-6`}>
        <ResultDisplay
          title="Trascrizione"
          text={transcription}
          isLoading={isLoading && !transcription}
          isStreaming={(isLoading || isEnhancingOriginal) && !!transcription}
          icon="📝"
          onGenerateLesson={() => handleGenerateLesson(transcription, sourceLanguage, setIsGeneratingLessonOriginal)}
          isGeneratingLesson={isGeneratingLessonOriginal}
          onEnhance={handleEnhanceOriginal}
          isEnhancing={isEnhancingOriginal}
          onFullscreen={() => openFullscreen('Trascrizione', transcription)}
          onTimestampClick={handleTimestampClick}
        />
        {wantsTranslation && (
          <ResultDisplay
            title={`Traduzione in ${targetLanguage}`}
            text={translation}
            isLoading={(isLoading || isTranslating) && !translation}
            isStreaming={(isTranslating || isEnhancingTranslated) && !!translation}
            icon={LANGUAGE_FLAGS[targetLanguage] || '🌍'}
            onGenerateLesson={() => handleGenerateLesson(translation, targetLanguage, setIsGeneratingLessonTranslated)}
            isGeneratingLesson={isGeneratingLessonTranslated}
            onFullscreen={() => openFullscreen(`Traduzione in ${targetLanguage}`, translation)}
            onEnhance={handleEnhanceTranslated}
            isEnhancing={isEnhancingTranslated}
            onTimestampClick={handleTimestampClick}
          />
        )}
      </div>
    </div>
  );
  
  const renderApiError = () => (
    <div className="animate-fade-in text-center p-8 bg-red-50 rounded-3xl border-2 border-red-200 max-w-2xl mx-auto">
        <span className="text-6xl" role="img" aria-label="Sad cat">😿</span>
        <h2 className="text-3xl font-extrabold text-red-700 mt-4">Miao! C'è un problema tecnico...</h2>
        <div className="text-red-600 text-lg mt-2 mb-6 whitespace-pre-wrap text-left bg-red-100/50 p-4 rounded-lg border border-red-200">{apiError}</div>
        <div className="flex justify-center">
            <button
                onClick={verifyApi}
                disabled={isRetryingApiCheck || cooldown > 0}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-transparent text-base font-bold rounded-full text-white bg-red-600 hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500 disabled:bg-red-400 disabled:cursor-not-allowed transition-all"
            >
                {isRetryingApiCheck ? <Spinner size="small" /> : null}
                <span className="ml-1">
                  {isRetryingApiCheck
                    ? 'Verificando...'
                    : cooldown > 0
                    ? `Attendi ${cooldown}s...`
                    : 'Riprova'}
                </span>
            </button>
        </div>
        <p className="text-gray-500 mt-4">Se il problema persiste, segui la guida qui sopra e ricarica la pagina.</p>
    </div>
  );

  const renderMainContent = () => {
    if (apiError) {
      return renderApiError();
    }
    // The spinner will show on initial load AND when retrying.
    if (!isApiReady) {
      return (
        <div className="flex flex-col items-center justify-center gap-4 p-8 text-center animate-fade-in">
          <Spinner />
          <p className="text-lg font-semibold text-primary mt-4">Connessione a MemoMeow in corso...</p>
          <p className="text-textSecondary">Sto verificando la configurazione, un attimo! 🐾</p>
        </div>
      );
    }
    return view === 'setup' ? renderSetup() : renderResults();
  };

  return (
    <>
      <Header onCatClick={handleCatClick} onTitleClick={resetApp} />
      {showEmojiRain && <EmojiRainAnimation onAnimationEnd={handleAnimationEnd} />}
      <main className="container mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {renderMainContent()}
      </main>
      
      {isFullscreen && fullscreenContent && (
        <div className="fixed inset-0 bg-background/90 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in" onClick={() => setIsFullscreen(false)}>
            <div className="bg-surface w-full h-full max-w-7xl max-h-[90vh] rounded-2xl shadow-2xl flex flex-col p-4 sm:p-6 relative border border-border" onClick={(e) => e.stopPropagation()}>
                <div className="flex justify-between items-center mb-4 flex-shrink-0">
                    <h2 className="text-2xl font-bold text-textPrimary">{fullscreenContent.title}</h2>
                    <button 
                      onClick={() => setIsFullscreen(false)} 
                      className="p-2 w-10 h-10 flex items-center justify-center text-xl rounded-full text-textSecondary hover:bg-slate-100 hover:text-textPrimary transition-colors"
                      aria-label="Chiudi"
                    >
                      &#10005;
                    </button>
                </div>
                <div className="prose max-w-none text-textSecondary flex-grow overflow-y-auto bg-slate-50 p-4 rounded-lg">
                    {fullscreenContent.text.split('\n').map((line, index) => (
                      <p key={index}>{line || '\u00A0'}</p>
                    ))}
                </div>
            </div>
        </div>
      )}
    </>
  );
};

export default App;
