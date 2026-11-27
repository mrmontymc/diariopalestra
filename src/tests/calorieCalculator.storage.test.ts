// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  BIOMETRICS_STORAGE_KEY,
  DEFAULT_USER_PROFILE,
  getSavedUserProfile,
  saveUserProfile,
} from '../utils/calorieCalculator';

describe('calorieCalculator storage & ambiente jsdom/Testing Library', () => {
  it('restituisce DEFAULT_USER_PROFILE quando localStorage è vuoto o corrotto', () => {
    expect(getSavedUserProfile()).toEqual(DEFAULT_USER_PROFILE);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    window.localStorage.setItem(BIOMETRICS_STORAGE_KEY, '{json-non-valido');
    expect(getSavedUserProfile()).toEqual(DEFAULT_USER_PROFILE);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('salva, legge e applica i limiti biometrici in localStorage', () => {
    saveUserProfile({
      gender: 'donna',
      weightKg: 62,
      heightCm: 168,
      age: 29,
    });
    expect(getSavedUserProfile()).toEqual({
      gender: 'donna',
      weightKg: 62,
      heightCm: 168,
      age: 29,
    });

    window.localStorage.setItem(
      BIOMETRICS_STORAGE_KEY,
      JSON.stringify({ gender: 'altro', weightKg: 400, heightCm: 80, age: 5 })
    );
    expect(getSavedUserProfile()).toEqual({
      gender: 'uomo',
      weightKg: 250,
      heightCm: 100,
      age: 12,
    });
  });

  it('verifica il corretto funzionamento di React Testing Library e jest-dom', () => {
    render(createElement('div', { 'data-testid': 'probe' }, 'IronTrack Ready'));
    expect(screen.getByTestId('probe')).toHaveTextContent('IronTrack Ready');
  });
});
