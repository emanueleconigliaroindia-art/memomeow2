import React, { useState } from 'react';
import { Spinner } from './Spinner';

interface ResultDisplayProps {
  title: string;
  text: string;
  isStreaming?: boolean;
  isLoading?: boolean;
  icon?: string;
  onGenerateLesson?: () => void;
  isGeneratingLesson?: boolean;
  onFullscreen?: () => void;
  onEnhance?: () => void;
  isEnhancing?: boolean;
  onTimestampClick?: (seconds: number) => void;
}

export const ResultDisplay: React.FC<ResultDisplayProps> = ({ 
  title, 
  text, 
  isStreaming = false, 
  isLoading = false, 
  icon,
  onGenerateLesson,
  isGeneratingLesson,
  onFullscreen,
  onEnhance,
  isEnhancing,
  onTimestampClick,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const fileName = `${title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.txt`;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };
  
  const parseTimestampToSeconds = (timestamp: string): number => {
      const timeParts = timestamp.replace(/[\[\]]/g, '').split(':');
      if (timeParts.length === 3) {
          const hours = parseInt(timeParts[0], 10);
          const minutes = parseInt(timeParts[1], 10);
          const seconds = parseInt(timeParts[2], 10);
          if (!isNaN(hours) && !isNaN(minutes) && !isNaN(seconds)) {
              return (hours * 3600) + (minutes * 60) + seconds;
          }
      }
      return 0;
  };

  const renderContent = () => {
    if (isLoading) {
      return (
        <div className="flex flex-col items-center justify-center h-full text-textSecondary">
          <Spinner />
          <p className="mt-2 font-medium">MemoMeow sta pensando... 🤔</p>
        </div>
      );
    }
    if (text) {
        const TIMESTAMP_REGEX = /(\[\d{2}:\d{2}:\d{2}\])/g;
        // Pre-process text to ensure a newline before each timestamp, then trim leading/trailing whitespace.
        const formattedText = text.replace(TIMESTAMP_REGEX, '\n$1').trim();

        return formattedText.split('\n').map((line, index) => {
            // Don't render empty paragraphs for consecutive newlines
            if (line.trim() === '') {
                return null;
            }
            
            const parts = line.split(TIMESTAMP_REGEX);

            return (
                <p key={index} className="mb-2">
                    {parts.map((part, partIndex) => {
                        if (TIMESTAMP_REGEX.test(part)) {
                            const handleTimestampClick = () => {
                                if (onTimestampClick) {
                                    const seconds = parseTimestampToSeconds(part);
                                    onTimestampClick(seconds);
                                }
                            };
                            return (
                                <button
                                    key={partIndex}
                                    onClick={handleTimestampClick}
                                    disabled={!onTimestampClick}
                                    className="font-bold text-primary-dark hover:underline focus:outline-none focus:ring-2 focus:ring-primary-light rounded-sm transition-colors disabled:text-textSecondary disabled:no-underline disabled:cursor-default"
                                    title={onTimestampClick ? `Riproduci da ${part}` : 'Timestamp'}
                                >
                                    {part}
                                </button>
                            );
                        }
                        return <span key={partIndex}>{part}</span>;
                    })}
                </p>
            );
        });
    }
    return <p className="text-textSecondary font-medium">Nessun contenuto da mostrare. 😿</p>;
  };

  return (
    <div className="bg-surface p-4 sm:p-6 rounded-2xl shadow-sm border border-border relative h-full flex flex-col">
      <div className="flex justify-between items-start mb-4">
        <h3 className="text-xl font-bold text-textPrimary flex items-center gap-3">
          {icon && <span className="text-2xl">{icon}</span>}
          <span>{title}</span>
          {isStreaming && !isLoading && <span className="w-2 h-2 bg-accent rounded-full animate-pulse"></span>}
        </h3>
        <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0 -mr-2">
          {onFullscreen && (
            <button
              onClick={onFullscreen}
              disabled={!text || isLoading}
              className="px-3 py-1.5 text-sm font-semibold rounded-full text-textSecondary hover:bg-slate-100 hover:text-textPrimary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title="Visualizza a schermo intero"
            >
              Zoom
            </button>
          )}
          <button
            onClick={handleDownload}
            disabled={!text || isLoading}
            className="px-3 py-1.5 text-sm font-semibold rounded-full text-textSecondary hover:bg-slate-100 hover:text-textPrimary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title="Scarica file .txt"
          >
            Scarica
          </button>
          <button
            onClick={handleCopy}
            disabled={!text || isLoading}
            className="px-3 py-1.5 text-sm font-semibold rounded-full text-textSecondary hover:bg-slate-100 hover:text-textPrimary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title="Copia negli appunti"
          >
            {copied ? 'Fatto!' : 'Copia'}
          </button>
        </div>
      </div>
      
      {(onGenerateLesson || onEnhance) && (
        <div className="mb-4 flex flex-col sm:flex-row gap-3">
            {onEnhance && (
              <button
                onClick={onEnhance}
                disabled={isLoading || isGeneratingLesson || isEnhancing || !text}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 border border-transparent text-base font-bold rounded-full shadow-sm text-white bg-primary hover:bg-primary-dark focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary disabled:bg-slate-400 disabled:cursor-not-allowed transition-all"
              >
                {isEnhancing ? <Spinner size="small" /> : null}
                <span className="ml-1">{isEnhancing ? 'Migliorando...' : 'Migliora Trascrizione'}</span>
              </button>
            )}
            {onGenerateLesson && (
              <button
                  onClick={onGenerateLesson}
                  disabled={isLoading || isGeneratingLesson || isEnhancing || !text}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 border border-transparent text-base font-bold rounded-full shadow-sm text-white bg-accent hover:bg-sky-500 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-accent disabled:bg-slate-400 disabled:cursor-not-allowed transition-all"
              >
                  {isGeneratingLesson ? <Spinner size="small" /> : null}
                  <span className="ml-1">{isGeneratingLesson ? 'Elaborando...' : 'Genera Lezione'}</span>
              </button>
            )}
        </div>
      )}

      <div className="prose prose-sm max-w-none text-textSecondary flex-grow h-96 overflow-y-auto pr-2 bg-slate-50 p-4 rounded-xl border border-border">
        {renderContent()}
      </div>
    </div>
  );
};