import React from 'react';

interface CinemaBeatSparksProps {
  active?: boolean;
}

// Cinema particle sparks intentionally removed for minimal GPU usage.
export const CinemaBeatSparks: React.FC<CinemaBeatSparksProps> = React.memo(() => null);
CinemaBeatSparks.displayName = 'CinemaBeatSparks';
