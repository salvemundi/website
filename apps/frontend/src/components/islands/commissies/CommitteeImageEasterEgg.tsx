'use client';

import { useState, type CSSProperties, type MouseEvent } from 'react';
import Image from 'next/image';

interface CommitteeImageEasterEggProps {
    src: string;
    alternateSrc: string;
    alt: string;
    style?: CSSProperties;
}

/** Committee picture that swaps to a second image on left- or right-click. */
export default function CommitteeImageEasterEgg({ src, alternateSrc, alt, style }: CommitteeImageEasterEggProps) {
    const [showAlternate, setShowAlternate] = useState(false);

    const toggle = () => setShowAlternate((current) => !current);

    const handleContextMenu = (event: MouseEvent<HTMLImageElement>) => {
        event.preventDefault();
        toggle();
    };

    return (
        <Image
            src={showAlternate ? alternateSrc : src}
            alt={alt}
            fill
            className="object-contain"
            style={style}
            priority
            onClick={toggle}
            onContextMenu={handleContextMenu}
        />
    );
}
