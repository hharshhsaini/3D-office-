/**
 * Types for the Supabase schema in supabase/migrations (written to match it; regenerate with
 * `npx supabase gen types typescript --project-id <ref> > src/lib/database.types.ts` once a
 * project exists and keep the exported aliases at the bottom).
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Rel<Name extends string, Col extends string, Ref extends string> = {
  foreignKeyName: Name;
  columns: [Col];
  isOneToOne: false;
  referencedRelation: Ref;
  referencedColumns: ["id"];
};

export type AppRole = "employee" | "admin";
export type AccountStatus = "pending" | "active" | "suspended";
export type ReportStatus = "draft" | "submitted";
export type ReportHealth = "on_track" | "needs_attention" | "blocked" | "day_off";
export type TaskStatus = "not_started" | "in_progress" | "completed" | "blocked";
export type ProjectStatus = "planned" | "active" | "on_hold" | "completed" | "archived";
export type ReportVisibility = "admins_only" | "all_employees";
export type AvatarGender = "male" | "female";

export type Database = {
  __InternalSupabase: { PostgrestVersion: "12" };
  public: {
    Tables: {
      company_settings: {
        Row: {
          id: boolean;
          company_name: string;
          allowed_email_domains: string[];
          timezone: string;
          report_visibility: ReportVisibility;
          report_edit_window_hours: number;
          report_backfill_days: number;
          updated_at: string;
        };
        Insert: never;
        Update: {
          company_name?: string;
          allowed_email_domains?: string[];
          timezone?: string;
          report_visibility?: ReportVisibility;
          report_edit_window_hours?: number;
          report_backfill_days?: number;
        };
        Relationships: [];
      };
      departments: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          color: string | null;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          color?: string | null;
          sort_order?: number;
        };
        Update: {
          name?: string;
          description?: string | null;
          color?: string | null;
          sort_order?: number;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          work_email: string;
          full_name: string;
          avatar_path: string | null;
          job_title: string | null;
          department_id: string | null;
          manager_id: string | null;
          date_of_joining: string | null;
          bio: string | null;
          skills: string[];
          responsibilities: string[];
          role: AppRole;
          status: AccountStatus;
          avatar_gender: AvatarGender | null;
          approved_at: string | null;
          approved_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: {
          full_name?: string;
          avatar_path?: string | null;
          job_title?: string | null;
          department_id?: string | null;
          manager_id?: string | null;
          date_of_joining?: string | null;
          bio?: string | null;
          skills?: string[];
          responsibilities?: string[];
          role?: AppRole;
          status?: AccountStatus;
          avatar_gender?: AvatarGender | null;
        };
        Relationships: [
          Rel<"profiles_department_id_fkey", "department_id", "departments">,
          Rel<"profiles_manager_id_fkey", "manager_id", "profiles">,
          Rel<"profiles_approved_by_fkey", "approved_by", "profiles">,
        ];
      };
      profile_private: {
        Row: {
          profile_id: string;
          personal_email: string | null;
          phone: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone: string | null;
          address: string | null;
          updated_at: string;
        };
        Insert: {
          profile_id: string;
          personal_email?: string | null;
          phone?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          address?: string | null;
        };
        Update: {
          personal_email?: string | null;
          phone?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone?: string | null;
          address?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "profile_private_profile_id_fkey";
            columns: ["profile_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      invitations: {
        Row: {
          id: string;
          email: string;
          role: AppRole;
          department_id: string | null;
          job_title: string | null;
          invited_by: string | null;
          created_at: string;
          expires_at: string;
          accepted_at: string | null;
          accepted_by: string | null;
          revoked_at: string | null;
        };
        Insert: {
          email: string;
          role?: AppRole;
          department_id?: string | null;
          job_title?: string | null;
          invited_by?: string | null;
          expires_at?: string;
        };
        Update: {
          revoked_at?: string | null;
          expires_at?: string;
        };
        Relationships: [
          Rel<"invitations_department_id_fkey", "department_id", "departments">,
          Rel<"invitations_invited_by_fkey", "invited_by", "profiles">,
          Rel<"invitations_accepted_by_fkey", "accepted_by", "profiles">,
        ];
      };
      projects: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          department_id: string | null;
          owner_id: string | null;
          status: ProjectStatus;
          start_date: string | null;
          deadline: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          name: string;
          description?: string | null;
          department_id?: string | null;
          owner_id?: string | null;
          status?: ProjectStatus;
          start_date?: string | null;
          deadline?: string | null;
          created_by?: string | null;
        };
        Update: {
          name?: string;
          description?: string | null;
          department_id?: string | null;
          owner_id?: string | null;
          status?: ProjectStatus;
          start_date?: string | null;
          deadline?: string | null;
        };
        Relationships: [
          Rel<"projects_department_id_fkey", "department_id", "departments">,
          Rel<"projects_owner_id_fkey", "owner_id", "profiles">,
          Rel<"projects_created_by_fkey", "created_by", "profiles">,
        ];
      };
      project_members: {
        Row: {
          project_id: string;
          profile_id: string;
          member_role: string | null;
          added_by: string | null;
          added_at: string;
        };
        Insert: {
          project_id: string;
          profile_id: string;
          member_role?: string | null;
          added_by?: string | null;
        };
        Update: {
          member_role?: string | null;
        };
        Relationships: [
          Rel<"project_members_project_id_fkey", "project_id", "projects">,
          Rel<"project_members_profile_id_fkey", "profile_id", "profiles">,
          Rel<"project_members_added_by_fkey", "added_by", "profiles">,
        ];
      };
      daily_reports: {
        Row: {
          id: string;
          employee_id: string;
          report_date: string;
          status: ReportStatus;
          overall_status: ReportHealth;
          summary: string | null;
          blockers: string | null;
          plan_tomorrow: string | null;
          links: string[];
          submitted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [Rel<"daily_reports_employee_id_fkey", "employee_id", "profiles">];
      };
      work_tasks: {
        Row: {
          id: string;
          report_id: string;
          employee_id: string;
          project_id: string | null;
          title: string;
          description: string | null;
          status: TaskStatus;
          minutes_spent: number | null;
          deliverable_url: string | null;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          Rel<"work_tasks_report_id_fkey", "report_id", "daily_reports">,
          Rel<"work_tasks_employee_id_fkey", "employee_id", "profiles">,
          Rel<"work_tasks_project_id_fkey", "project_id", "projects">,
        ];
      };
      report_attachments: {
        Row: {
          id: string;
          report_id: string;
          employee_id: string;
          storage_path: string;
          file_name: string;
          mime_type: string | null;
          size_bytes: number | null;
          created_at: string;
        };
        Insert: {
          report_id: string;
          employee_id: string;
          storage_path: string;
          file_name: string;
          mime_type?: string | null;
          size_bytes?: number | null;
        };
        Update: never;
        Relationships: [
          Rel<"report_attachments_report_id_fkey", "report_id", "daily_reports">,
          Rel<"report_attachments_employee_id_fkey", "employee_id", "profiles">,
        ];
      };
      avatar_registry: {
        Row: {
          id: string;
          employee_id: string;
          model_url: string | null;
          position_x: number;
          position_y: number;
          position_z: number;
          rotation_x_deg: number;
          rotation_y_deg: number;
          rotation_z_deg: number;
          scale: number;
          enabled: boolean;
          notes: string | null;
          animation: string | null;
          seat_id: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          employee_id: string;
          model_url?: string | null;
          position_x?: number;
          position_y?: number;
          position_z?: number;
          rotation_x_deg?: number;
          rotation_y_deg?: number;
          rotation_z_deg?: number;
          scale?: number;
          enabled?: boolean;
          notes?: string | null;
          animation?: string | null;
          seat_id?: string | null;
          updated_by?: string | null;
        };
        Update: {
          model_url?: string | null;
          position_x?: number;
          position_y?: number;
          position_z?: number;
          rotation_x_deg?: number;
          rotation_y_deg?: number;
          rotation_z_deg?: number;
          scale?: number;
          enabled?: boolean;
          notes?: string | null;
          animation?: string | null;
          seat_id?: string | null;
          updated_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "avatar_registry_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          Rel<"avatar_registry_updated_by_fkey", "updated_by", "profiles">,
        ];
      };
      seat_assignments: {
        Row: {
          seat_id: string;
          employee_id: string;
          chosen_at: string;
        };
        Insert: {
          seat_id: string;
          employee_id: string;
        };
        Update: {
          seat_id?: string;
          employee_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "seat_assignments_employee_id_fkey";
            columns: ["employee_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      save_daily_report: {
        Args: {
          p_report_date: string;
          p_summary: string | null;
          p_blockers: string | null;
          p_plan_tomorrow: string | null;
          p_overall_status: ReportHealth;
          p_links: string[];
          p_tasks: Json;
          p_submit: boolean;
        };
        Returns: string;
      };
      signup_email_allowed: { Args: { p_email: string }; Returns: boolean };
      is_admin: { Args: Record<string, never>; Returns: boolean };
      is_active_member: { Args: Record<string, never>; Returns: boolean };
      company_today: { Args: Record<string, never>; Returns: string };
      manager_choices: { Args: Record<string, never>; Returns: { id: string; full_name: string; job_title: string | null }[] };
    };
    Enums: {
      app_role: AppRole;
      account_status: AccountStatus;
      report_status: ReportStatus;
      report_health: ReportHealth;
      task_status: TaskStatus;
      project_status: ProjectStatus;
      report_visibility: ReportVisibility;
      avatar_gender: AvatarGender;
    };
    CompositeTypes: { [_ in never]: never };
  };
};

type PublicTables = Database["public"]["Tables"];
export type Row<T extends keyof PublicTables> = PublicTables[T]["Row"];

export type CompanySettings = Row<"company_settings">;
export type Department = Row<"departments">;
export type Profile = Row<"profiles">;
export type ProfilePrivate = Row<"profile_private">;
export type Invitation = Row<"invitations">;
export type Project = Row<"projects">;
export type ProjectMember = Row<"project_members">;
export type DailyReport = Row<"daily_reports">;
export type WorkTask = Row<"work_tasks">;
export type ReportAttachment = Row<"report_attachments">;
export type AvatarRegistryEntry = Row<"avatar_registry">;
export type SeatAssignment = Row<"seat_assignments">;
