import React from 'react';

interface CinemaGravityFieldProps {
  active?: boolean;
}

// Cinema gravity/shockwave particles intentionally removed for minimal GPU usage.
export const CinemaGravityField: React.FC<CinemaGravityFieldProps> = React.memo(() => null);
CinemaGravityField.displayName = 'CinemaGravityField';
