
import React from 'react';

interface HeaderProps {
    onCatClick: () => void;
    onTitleClick: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onCatClick, onTitleClick }) => {
  return (
    <header className="bg-surface shadow-sm border-b border-border sticky top-0 z-10">
      <div className="container mx-auto px-4 py-3 flex justify-center items-center gap-4">
        <button 
          onClick={onCatClick}
          className="text-4xl transition-transform transform hover:scale-110 hover:rotate-[-12deg] focus:outline-none"
          aria-label="Easter egg"
        >
          🐱
        </button>
        <button onClick={onTitleClick} className="focus:outline-none">
            <h1 className="text-3xl font-extrabold text-textPrimary tracking-wide hover:text-primary transition-colors">
              MemoMeow
            </h1>
        </button>
      </div>
    </header>
  );
};
