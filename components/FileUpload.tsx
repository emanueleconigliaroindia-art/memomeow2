
import React from 'react';

interface FileUploadProps {
  onFileSelect: (files: File[]) => void;
  disabled: boolean;
}

export const FileUpload: React.FC<FileUploadProps> = ({ onFileSelect, disabled }) => {
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) {
      return;
    }

    const allFiles = Array.from(fileList);
    // Filter for audio files and prepare to warn the user about ignored files.
    const audioFiles = allFiles.filter((file: File) => file.type.startsWith('audio/'));
    const nonAudioFilesCount = allFiles.length - audioFiles.length;

    // If there are valid files, process them and optionally warn about ignored files.
    if (audioFiles.length > 0) {
      onFileSelect(audioFiles);
      if (nonAudioFilesCount > 0) {
        const plural = nonAudioFilesCount > 1;
        const message = `Attenzione: ${nonAudioFilesCount} file${plural ? 's' : ''} non audio ${plural ? 'sono stati ignorati' : 'è stato ignorato'}. 😿`;
        alert(message);
      }
    } 
    // If there are no valid files at all, show an error.
    else {
      alert("Nessun file audio valido selezionato. Per favore, carica almeno un file audio. I nostri gattini non sanno leggere altri formati! 😿");
    }

    // Reset input value to allow re-uploading the same file(s).
    e.target.value = '';
  };

  return (
    <>
        <input
            type="file"
            id="file-upload"
            className="hidden"
            accept="audio/*"
            onChange={handleFileChange}
            disabled={disabled}
            multiple
        />
        <label
            htmlFor="file-upload"
            className={`flex-1 inline-flex items-center justify-center gap-2 px-6 py-3 border border-border text-base font-bold rounded-full text-primary bg-primary/10 hover:bg-primary/20 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary disabled:opacity-50 transition-all ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
        >
            Carica File Audio
        </label>
    </>
  );
};
