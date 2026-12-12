import { createContext } from 'react';
import { createScrollSignal } from './viewport';
export const ViewportContext = createContext<ReturnType<typeof createScrollSignal> | null>(null);
