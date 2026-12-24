import React, { useState } from 'react';
import { Bookmark, Plus, Trash2, Check } from 'lucide-react';
import { useProfilesStore } from '../../stores/profilesStore';

interface SavedProfilesBarProps {
  compact?: boolean;
}

export const SavedProfilesBar: React.FC<SavedProfilesBarProps> = ({ compact = false }) => {
  const { profiles, activeProfileId, applyProfile, saveCurrentProfile, deleteProfile } = useProfilesStore();
  const [newName, setNewName] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const created = saveCurrentProfile(newName);
    if (created) {
      setNewName('');
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    }
  };

  return (
    <div className="nt-shell p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-white/10">
        <div className="flex items-center gap-2">
          <Bookmark className="w-4 h-4 text-[#2ee6ff] shrink-0" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">
            Saved Room & Vibe Profiles
          </h3>
          {!compact && (
            <span className="text-[10.5px] text-slate-300 hidden sm:inline">
              One-click snapshot for EQ, Spatial/8D, Vibe Speed, Reverb & Dual Delay
            </span>
          )}
        </div>

        <form onSubmit={handleSave} className="flex items-center gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Snapshot name..."
            maxLength={28}
            className="nt-input-recessed rounded-full px-3 py-1.5 text-xs w-36 sm:w-44 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="px-3.5 py-1.5 rounded-full nt-pill-active text-xs font-bold cursor-pointer disabled:opacity-45 flex items-center gap-1 whitespace-nowrap"
          >
            {savedNotice ? <Check className="w-3.5 h-3.5 text-[#2ee6ff]" /> : <Plus className="w-3.5 h-3.5 text-[#2ee6ff]" />}
            <span>{savedNotice ? 'Saved' : 'Save Snapshot'}</span>
          </button>
        </form>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {profiles.map((profile) => {
          const isActive = activeProfileId === profile.id;
          return (
            <div key={profile.id} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => applyProfile(profile.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer flex items-center gap-1.5 ${
                  isActive ? 'nt-pill-active nt-cyan-ring' : 'nt-pill'
                }`}
                title={profile.description}
              >
                <span>{profile.name}</span>
              </button>
              {!profile.isBuiltIn && (
                <button
                  type="button"
                  onClick={() => deleteProfile(profile.id)}
                  className="w-7 h-7 rounded-full nt-chip-dark text-rose-300 hover:text-rose-200 flex items-center justify-center cursor-pointer"
                  title={`Delete ${profile.name}`}
                  aria-label={`Delete profile ${profile.name}`}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
