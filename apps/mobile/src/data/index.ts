// Single point that chooses the data implementation.
// Mock/seed data is used ONLY when EXPO_PUBLIC_DEMO_MODE is explicitly
// set; otherwise the real HTTP API is used and failures surface as
// honest error/offline states (never silent seed fallback).
import { DEMO_MODE } from './config';
import { HttpRepository } from './httpRepository';
import { MockRepository } from './mockRepository';
import { LerivoRepository } from './repository';

export const repository: LerivoRepository = DEMO_MODE
  ? new MockRepository()
  : new HttpRepository();

export { DEMO_MODE } from './config';
export { API_BASE_URL } from './config';
