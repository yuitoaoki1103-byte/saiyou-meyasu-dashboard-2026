declare module "@supabase/supabase-js" {
  export type User = {
    email?: string;
  };

  export type RealtimeChannel = {
    on: (...args: any[]) => RealtimeChannel;
    subscribe: (...args: any[]) => RealtimeChannel;
  };

  export function createClient(url: string, key: string): any;
}
