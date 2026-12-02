import React, { useEffect, useRef, useState } from 'react';
import { optimizeCloudinaryImageUrl } from '../utils/cloudinaryMedia';

interface OptimizedImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
  fallbackSrc?: string;
  cloudinaryWidth?: number;
  priority?: boolean;
  wrapperClassName?: string;
}

const DEFAULT_FALLBACK =
  'https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=400&auto=format&fit=crop&q=80';

export const OptimizedImage: React.FC<OptimizedImageProps> = ({
  src,
  alt,
  fallbackSrc = DEFAULT_FALLBACK,
  cloudinaryWidth = 720,
  priority = false,
  wrapperClassName = 'relative w-full h-full overflow-hidden bg-slate-200 dark:bg-slate-800',
  className = 'w-full h-full object-cover',
  onLoad,
  onError,
  ...rest
}) => {
  const optimizedSrc = optimizeCloudinaryImageUrl(src, { width: cloudinaryWidth }) || fallbackSrc;
  const [currentSrc, setCurrentSrc] = useState(optimizedSrc);
  const [loaded, setLoaded] = useState(
    () => optimizedSrc.startsWith('data:') || optimizedSrc.startsWith('blob:')
  );
  const imgRef = useRef<HTMLImageElement | null>(null);
  const prevSrcRef = useRef(optimizedSrc);

  useEffect(() => {
    if (prevSrcRef.current !== optimizedSrc) {
      prevSrcRef.current = optimizedSrc;
      setCurrentSrc(optimizedSrc);
      setLoaded(optimizedSrc.startsWith('data:') || optimizedSrc.startsWith('blob:'));
    }
    const imgEl = imgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [optimizedSrc]);

  useEffect(() => {
    const imgEl = imgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [currentSrc]);

  const isVisible =
    loaded || currentSrc.startsWith('data:') || currentSrc.startsWith('blob:');

  return (
    <div className={wrapperClassName}>
      {!isVisible && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-slate-200 dark:bg-slate-800 animate-pulse"
        />
      )}
      <img
        ref={imgRef}
        src={currentSrc}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={(e) => {
          setLoaded(true);
          onLoad?.(e);
        }}
        onError={(e) => {
          if (currentSrc !== fallbackSrc) {
            setCurrentSrc(fallbackSrc);
          } else {
            setLoaded(true);
          }
          onError?.(e);
        }}
        className={`${className} transition-opacity duration-200 ${isVisible ? 'opacity-100' : 'opacity-0'}`}
        {...rest}
      />
    </div>
  );
};
