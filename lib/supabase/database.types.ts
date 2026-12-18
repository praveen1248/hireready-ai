/**
 * Mirrors supabase/migrations. Once the project is linked, regenerate with:
 * npx supabase gen types typescript --linked > lib/supabase/database.types.ts
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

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
      resumes: {
        Row: {
          id: string;
          user_id: string;
          original_filename: string;
          file_ext: string;
          size_bytes: number;
          storage_path: string;
          status: string;
          failure_code: string | null;
          extracted_text: string | null;
          page_count: number | null;
          word_count: number | null;
          created_at: string;
          updated_at: string;
        };
        /** Candidates may supply only user_id, original_filename, file_ext and size_bytes. */
        Insert: {
          id?: string;
          user_id: string;
          original_filename: string;
          file_ext: string;
          size_bytes: number;
          storage_path?: never;
          status?: string;
          failure_code?: string | null;
          extracted_text?: string | null;
          page_count?: number | null;
          word_count?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        /** Service role only. */
        Update: {
          id?: string;
          user_id?: string;
          original_filename?: string;
          file_ext?: string;
          size_bytes?: number;
          storage_path?: never;
          status?: string;
          failure_code?: string | null;
          extracted_text?: string | null;
          page_count?: number | null;
          word_count?: number | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      resume_analyses: {
        Row: {
          id: string;
          resume_id: string;
          user_id: string;
          status: string;
          target_role: string;
          career_stage: string | null;
          model: string;
          prompt_version: string;
          overall_score: number | null;
          result: Json | null;
          error_code: string | null;
          input_tokens: number | null;
          output_tokens: number | null;
          started_at: string;
          lease_expires_at: string;
          completed_at: string | null;
          created_at: string;
        };
        /** Service role only. */
        Insert: {
          id?: string;
          resume_id: string;
          user_id: string;
          status?: string;
          target_role: string;
          career_stage?: string | null;
          model: string;
          prompt_version: string;
          overall_score?: number | null;
          result?: Json | null;
          error_code?: string | null;
          input_tokens?: number | null;
          output_tokens?: number | null;
          started_at?: string;
          lease_expires_at?: string;
          completed_at?: string | null;
          created_at?: string;
        };
        /** Service role only. */
        Update: {
          id?: string;
          resume_id?: string;
          user_id?: string;
          status?: string;
          target_role?: string;
          career_stage?: string | null;
          model?: string;
          prompt_version?: string;
          overall_score?: number | null;
          result?: Json | null;
          error_code?: string | null;
          input_tokens?: number | null;
          output_tokens?: number | null;
          started_at?: string;
          lease_expires_at?: string;
          completed_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "resume_analyses_resume_owner_fkey";
            columns: ["resume_id", "user_id"];
            isOneToOne: false;
            referencedRelation: "resumes";
            referencedColumns: ["id", "user_id"];
          },
        ];
      };
      /** Service role only. Candidates have no access. */
      resume_analysis_usage: {
        Row: {
          id: number;
          user_id: string;
          analysis_id: string;
          created_at: string;
        };
        Insert: {
          id?: never;
          user_id: string;
          analysis_id: string;
          created_at?: string;
        };
        Update: {
          id?: never;
          user_id?: string;
          analysis_id?: string;
          created_at?: string;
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
