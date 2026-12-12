import React, { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";

interface ResilientImageProps {
  src: string;
  alt: string;
  fallbackTitle?: string;
  className?: string;
}

function sanitizeSafeImageSrc(rawSrc: string): string | null {
  const trimmed = rawSrc.trim();
  if (!trimmed) return null;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\r\n]+$/i.test(trimmed)) {
    return trimmed.replace(/[\r\n]+/g, "");
  }
  if (/^\/(?!\/)[^\s"'<>]+$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith("blob:") && typeof window !== "undefined") {
    try {
      const innerUrl = new URL(trimmed.slice("blob:".length));
      if (innerUrl.origin === window.location.origin) {
        return trimmed;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export const ResilientImage: React.FC<ResilientImageProps> = ({
  src,
  alt,
  fallbackTitle,
  className = "",
}) => {
  const [failed, setFailed] = useState(false);
  const safeSrc = sanitizeSafeImageSrc(src);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !safeSrc) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 text-slate-500 p-6 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <BookOpen className="h-7 w-7 text-slate-400 mb-2" aria-hidden="true" />
        {fallbackTitle && (
          <span className="text-xs font-medium text-slate-600">{fallbackTitle}</span>
        )}
      </div>
    );
  }

  return (
    <img
      src={safeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
