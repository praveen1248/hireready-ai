/**
 * Mirrors supabase/migrations. Once the project is linked, regenerate with:
 * npx supabase gen types typescript --linked > lib/supabase/database.types.ts
 */
export type Database = {
  public: {
    Tables: {
      candidate_profiles: {
        Row: {
          id: string;
          full_name: string;
          target_role: string;
          career_stage: string;
          country: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name: string;
          target_role: string;
          career_stage: string;
          country?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string;
          target_role?: string;
          career_stage?: string;
          country?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<never, never>;
    Functions: Record<never, never>;
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};
