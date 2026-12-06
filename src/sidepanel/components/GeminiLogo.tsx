
export function GeminiSparkleIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="geminiSparkGrad" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1a73e8" />
          <stop offset="55%" stopColor="#6c5ce7" />
          <stop offset="100%" stopColor="#a855f7" />
        </linearGradient>
      </defs>
      <path
        d="M12 2C12.7 7.1 16.9 11.3 22 12C16.9 12.7 12.7 16.9 12 22C11.3 16.9 7.1 12.7 2 12C7.1 11.3 11.3 7.1 12 2Z"
        fill="url(#geminiSparkGrad)"
      />
    </svg>
  );
}

export function GeminiBadgeLogo({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <div
      className={`gemini-gradient rounded-xl flex items-center justify-center shadow-md ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" fill="none" className="w-[62%] h-[62%]">
        <path
          d="M12 2.5C12.65 7.3 16.7 11.35 21.5 12C16.7 12.65 12.65 16.7 12 21.5C11.35 16.7 7.3 12.65 2.5 12C7.3 11.35 11.35 7.3 12 2.5Z"
          fill="#ffffff"
        />
      </svg>
    </div>
  );
}
