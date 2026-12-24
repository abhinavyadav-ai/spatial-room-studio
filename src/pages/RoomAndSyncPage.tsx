import React from 'react';
import { RoomSetupPage } from './RoomSetupPage';

interface RoomAndSyncPageProps {
  onNavigate?: (page: string) => void;
}

export const RoomAndSyncPage: React.FC<RoomAndSyncPageProps> = ({ onNavigate }) => {
  return <RoomSetupPage onNavigate={onNavigate} />;
};
