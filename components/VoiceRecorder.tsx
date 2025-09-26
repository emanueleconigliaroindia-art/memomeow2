import React from 'react';

interface VoiceRecorderProps {
  isRecording: boolean;
  recordingTime: number;
  onStart: () => void;
  onStop: () => void;
  disabled: boolean;
}

const formatTime = (seconds: number) => {
    const totalSeconds = Math.floor(seconds);
    const hrs = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;

    const paddedMins = mins.toString().padStart(2, '0');
    const paddedSecs = secs.toString().padStart(2, '0');

    if (hrs > 0) {
        return `${hrs.toString().padStart(2, '0')}:${paddedMins}:${paddedSecs}`;
    }
    return `${paddedMins}:${paddedSecs}`;
};

export const VoiceRecorder: React.FC<VoiceRecorderProps> = ({ isRecording, recordingTime, onStart, onStop, disabled }) => {
  if (isRecording) {
    return (
      <div className="flex-1 flex items-center justify-between px-4 py-2 border-2 border-red-400 bg-red-50 rounded-full animate-pulse transition-all">
        <div className="flex items-center gap-3">
            <span className="text-2xl" role="img" aria-label="Gatto">🐱</span>
            <div className="text-left">
                <p className="text-sm font-semibold text-red-700">Registrando...</p>
                <p className="text-lg font-bold font-mono text-red-800">{formatTime(recordingTime)}</p>
            </div>
        </div>
        <button 
            onClick={onStop} 
            className="inline-flex items-center justify-center px-5 py-2.5 border border-transparent text-base font-bold rounded-full text-white bg-red-600 hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500 transition-all"
        >
           Ferma
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={onStart}
      disabled={disabled}
      className="flex-1 inline-flex items-center justify-center gap-2 px-6 py-3 border border-border text-base font-bold rounded-full text-primary bg-primary/10 hover:bg-primary/20 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary disabled:opacity-50 transition-all disabled:cursor-not-allowed"
    >
        <span role="img" aria-label="Microfono">🎙️</span>
        <span>Registra Voce</span>
    </button>
  );
};
