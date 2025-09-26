
import React from 'react';

interface ProgressBarProps {
  progress: number;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({ progress }) => {
  const clampedProgress = Math.max(0, Math.min(100, progress));

  return (
    <div className="w-full bg-primary/20 rounded-full h-4 overflow-hidden" role="progressbar" aria-valuenow={clampedProgress} aria-valuemin={0} aria-valuemax={100}>
      <div
        className="bg-gradient-to-r from-primary-light to-primary h-4 rounded-full transition-all duration-300 ease-linear"
        style={{ width: `${clampedProgress}%` }}
      ></div>
    </div>
  );
};
