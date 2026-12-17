'use client';

import { useState, type CSSProperties, type MouseEvent } from 'react';
import Image from 'next/image';

interface CommitteeImageEasterEggProps {
    src: string;
    alternateSrc: string;
    alt: string;
    style?: CSSProperties;
}

/** Committee picture that swaps to a second image on right-click. */
export default function CommitteeImageEasterEgg({ src, alternateSrc, alt, style }: CommitteeImageEasterEggProps) {
    const [showAlternate, setShowAlternate] = useState(false);

    const handleContextMenu = (event: MouseEvent<HTMLImageElement>) => {
        event.preventDefault();
        setShowAlternate((current) => !current);
    };

    return (
        <Image
            src={showAlternate ? alternateSrc : src}
            alt={alt}
            fill
            className="object-contain"
            style={style}
            priority
            onContextMenu={handleContextMenu}
        />
    );
}
