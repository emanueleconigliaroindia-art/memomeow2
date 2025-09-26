import React, { useState, useRef, useEffect, useCallback, forwardRef, useImperativeHandle } from 'react';

const PlayIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" className="ml-0.5">
    <path d="M8 5v14l11-7z"></path>
  </svg>
);

const PauseIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
    <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"></path>
  </svg>
);

const formatTime = (timeInSeconds: number) => {
    if (isNaN(timeInSeconds) || timeInSeconds === Infinity) {
        return '00:00';
    }
    const seconds = Math.floor(timeInSeconds % 60);
    const minutes = Math.floor(timeInSeconds / 60) % 60;
    const hours = Math.floor(timeInSeconds / 3600);
    if (hours > 0) {
        return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }
    return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
};

export interface AudioPlayerActions {
  seekAndPlay: (timeInSeconds: number) => void;
}

interface AudioPreviewProps {
  src: string;
  duration: number;
}

export const AudioPreview = forwardRef<AudioPlayerActions, AudioPreviewProps>(({ src, duration }, ref) => {
    const audioRef = useRef<HTMLAudioElement>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);

    const stopAllOtherAudio = useCallback((currentAudio: HTMLAudioElement) => {
        document.querySelectorAll('audio').forEach(audio => {
            if (audio !== currentAudio && !audio.paused) {
                audio.pause();
                // We need to inform other components about this change. A simple way
                // is to dispatch a custom event.
                audio.dispatchEvent(new CustomEvent('externalpause'));
            }
        });
    }, []);

    useImperativeHandle(ref, () => ({
        seekAndPlay(timeInSeconds: number) {
            const audio = audioRef.current;
            if (audio) {
                stopAllOtherAudio(audio);
                audio.currentTime = timeInSeconds;
                audio.play().catch(e => console.error("Error seeking and playing audio:", e));
                setIsPlaying(true);
            }
        },
    }));

    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) return;

        const handleTimeUpdate = () => setCurrentTime(audio.currentTime);
        const handleEnded = () => {
            setIsPlaying(false);
            audio.currentTime = 0;
        };
        
        // Custom event listener to sync state if paused externally
        const handleExternalPause = () => setIsPlaying(false);

        audio.addEventListener('timeupdate', handleTimeUpdate);
        audio.addEventListener('ended', handleEnded);
        audio.addEventListener('externalpause', handleExternalPause);

        // When this specific audio element is played, pause others.
        const handlePlay = () => stopAllOtherAudio(audio);
        audio.addEventListener('play', handlePlay);

        return () => {
            audio.removeEventListener('timeupdate', handleTimeUpdate);
            audio.removeEventListener('ended', handleEnded);
            audio.removeEventListener('play', handlePlay);
            audio.removeEventListener('externalpause', handleExternalPause);
        };
    }, [src, stopAllOtherAudio]);
    
    const togglePlayPause = () => {
        const audio = audioRef.current;
        if (!audio) return;

        if (isPlaying) {
            audio.pause();
        } else {
            // Pause any other playing audio before starting this one
            stopAllOtherAudio(audio);
            audio.play().catch(e => console.error("Error playing audio:", e));
        }
        setIsPlaying(!isPlaying);
    };

    const handleSeek = (event: React.ChangeEvent<HTMLInputElement>) => {
        const audio = audioRef.current;
        if (!audio) return;
        const newTime = Number(event.target.value);
        audio.currentTime = newTime;
        setCurrentTime(newTime);
    };

    const progress = duration > 0 ? (currentTime / duration) * 100 : 0;

    return (
        <div className="flex items-center gap-3 w-full">
            <audio ref={audioRef} src={src} preload="metadata" className="hidden" />
            <button 
              onClick={togglePlayPause} 
              className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-full bg-primary/10 text-primary hover:bg-primary/20 transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
              aria-label={isPlaying ? "Pausa" : "Riproduci"}
            >
                {isPlaying ? <PauseIcon /> : <PlayIcon />}
            </button>
            <div className="flex-grow flex items-center gap-2">
                <span className="text-xs font-mono text-textSecondary w-12 text-center">{formatTime(currentTime)}</span>
                <div className="relative w-full h-1.5 bg-slate-200 rounded-full group flex items-center">
                    <div className="absolute top-0 left-0 h-full bg-primary rounded-full" style={{ width: `${progress}%` }}></div>
                    <div className="absolute w-3 h-3 bg-white border-2 border-primary rounded-full transition-transform transform group-hover:scale-110" style={{ left: `calc(${progress}% - 6px)` }}></div>
                    <input
                        type="range"
                        min="0"
                        max={duration || 1}
                        value={currentTime}
                        onChange={handleSeek}
                        className="absolute w-full h-full opacity-0 cursor-pointer"
                        aria-label="Barra di avanzamento"
                    />
                </div>
                <span className="text-xs font-mono text-textSecondary w-12 text-center">{formatTime(duration)}</span>
            </div>
        </div>
    );
});