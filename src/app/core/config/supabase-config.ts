import { InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';

export interface SupabaseConfig {
  url: string;
  key: string;
}

export const SUPABASE_CONFIG = new InjectionToken<SupabaseConfig>('SUPABASE_CONFIG', {
  providedIn: 'root',
  factory: () => ({
    url: environment.supabaseUrl,
    key: environment.supabaseKey
  })
});
