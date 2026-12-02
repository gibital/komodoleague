import 'react-native-get-random-values';
import 'react-native-url-polyfill/auto';
import { Buffer } from 'buffer';

const globals = globalThis as unknown as { Buffer?: typeof Buffer };
if (!globals.Buffer) globals.Buffer = Buffer;
