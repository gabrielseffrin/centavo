import { randomBytes } from 'node:crypto';
export const getRandomBytesAsync = async (n: number) => new Uint8Array(randomBytes(n));
