
import React, { useEffect, useMemo } from 'react';

interface EmojiRainAnimationProps {
    onAnimationEnd: () => void;
}

const EMOJIS = ['🎤', '📖', '📚', '🎙️', '📝'];
const NUM_EMOJIS = 50;

export const EmojiRainAnimation: React.FC<EmojiRainAnimationProps> = ({ onAnimationEnd }) => {

    useEffect(() => {
        const timer = setTimeout(() => {
            onAnimationEnd();
        }, 5000); // Animation lasts for 5 seconds

        return () => clearTimeout(timer);
    }, [onAnimationEnd]);

    const fallingEmojis = useMemo(() => {
        return Array.from({ length: NUM_EMOJIS }).map((_, i) => {
            const style = {
                left: `${Math.random() * 100}vw`,
                animationDuration: `${Math.random() * 2 + 3}s`, // 3s to 5s
                animationDelay: `${Math.random() * 2}s`,
                fontSize: `${Math.random() * 1.5 + 1}rem` // 1rem to 2.5rem
            };
            const emoji = EMOJIS[Math.floor(Math.random() * EMOJIS.length)];
            return <div key={i} className="falling-emoji" style={style}>{emoji}</div>;
        });
    }, []);

    return (
        <div className="emoji-rain-overlay">
            {fallingEmojis}
        </div>
    );
};
