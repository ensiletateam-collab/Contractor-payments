export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      checklist_items: {
        Row: {
          completed: boolean;
          completed_at: string | null;
          completed_by: string | null;
          created_at: string;
          id: string;
          label: string;
          mandatory: boolean;
          seq: number;
          stage_id: string;
          verified: boolean;
          verified_at: string | null;
          verified_by: string | null;
        };
        Insert: {
          completed?: boolean;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          id?: string;
          label: string;
          mandatory?: boolean;
          seq?: number;
          stage_id: string;
          verified?: boolean;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          completed?: boolean;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          id?: string;
          label?: string;
          mandatory?: boolean;
          seq?: number;
          stage_id?: string;
          verified?: boolean;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "checklist_items_stage_id_fkey";
            columns: ["stage_id"];
            isOneToOne: false;
            referencedRelation: "stages";
            referencedColumns: ["id"];
          },
        ];
      };
      boq_imports: {
        Row: {
          created_at: string;
          file_hash: string;
          file_name: string;
          id: string;
          imported_by: string;
          project_id: string;
        };
        Insert: {
          created_at?: string;
          file_hash: string;
          file_name: string;
          id?: string;
          imported_by?: string;
          project_id: string;
        };
        Update: {
          created_at?: string;
          file_hash?: string;
          file_name?: string;
          id?: string;
          imported_by?: string;
          project_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "boq_imports_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      boq_import_drafts: {
        Row: {
          created_at: string;
          file_hash: string;
          file_name: string;
          id: string;
          is_confirmed: boolean;
          items: Json;
          project_id: string;
          updated_at: string;
          updated_by: string;
        };
        Insert: {
          created_at?: string;
          file_hash: string;
          file_name: string;
          id?: string;
          is_confirmed?: boolean;
          items: Json;
          project_id: string;
          updated_at?: string;
          updated_by?: string;
        };
        Update: {
          created_at?: string;
          file_hash?: string;
          file_name?: string;
          id?: string;
          is_confirmed?: boolean;
          items?: Json;
          project_id?: string;
          updated_at?: string;
          updated_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "boq_import_drafts_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: true;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      contractors: {
        Row: {
          active: boolean;
          address: string | null;
          bank_account: string | null;
          bank_name: string | null;
          created_at: string;
          email: string | null;
          gstin: string | null;
          id: string;
          ifsc: string | null;
          name: string;
          pan: string | null;
          pan_verified: boolean | null;
          phone: string | null;
          trade: string | null;
        };
        Insert: {
          active?: boolean;
          address?: string | null;
          bank_account?: string | null;
          bank_name?: string | null;
          created_at?: string;
          email?: string | null;
          gstin?: string | null;
          id?: string;
          ifsc?: string | null;
          name: string;
          pan?: string | null;
          pan_verified?: boolean | null;
          phone?: string | null;
          trade?: string | null;
        };
        Update: {
          active?: boolean;
          address?: string | null;
          bank_account?: string | null;
          bank_name?: string | null;
          created_at?: string;
          email?: string | null;
          gstin?: string | null;
          id?: string;
          ifsc?: string | null;
          name?: string;
          pan?: string | null;
          pan_verified?: boolean | null;
          phone?: string | null;
          trade?: string | null;
        };
        Relationships: [];
      };
      activity_log: {
        Row: {
          id: string; created_at: string; actor_id: string | null; actor_name: string | null; actor_role: string | null;
          entity: string; action: string; summary: string; project_name: string | null; work_id: string | null; details: Json;
        };
        Insert: { entity: string; action: string; summary: string };
        Update: { summary?: string };
        Relationships: [];
      };
      payments: {
        Row: {
          amount: number;
          contractor_id: string;
          created_at: string;
          id: string;
          mode: string;
          notes: string | null;
          paid_by: string;
          paid_on: string;
          project_id: string;
          reference: string | null;
          payment_type: string;
          stage_id: string | null;
          work_id: string;
        };
        Insert: {
          amount: number;
          contractor_id: string;
          created_at?: string;
          id?: string;
          mode?: string;
          notes?: string | null;
          paid_by: string;
          paid_on?: string;
          project_id: string;
          reference?: string | null;
          stage_id: string | null;
          work_id: string;
        };
        Update: {
          amount?: number;
          contractor_id?: string;
          created_at?: string;
          id?: string;
          mode?: string;
          notes?: string | null;
          paid_by?: string;
          paid_on?: string;
          project_id?: string;
          reference?: string | null;
          stage_id?: string | null;
          work_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payments_contractor_id_fkey";
            columns: ["contractor_id"];
            isOneToOne: false;
            referencedRelation: "contractors";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_stage_id_fkey";
            columns: ["stage_id"];
            isOneToOne: false;
            referencedRelation: "stages";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payments_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          active: boolean;
          created_at: string;
          email: string | null;
          full_name: string | null;
          id: string;
        };
        Insert: {
          active?: boolean;
          created_at?: string;
          email?: string | null;
          full_name?: string | null;
          id: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          email?: string | null;
          full_name?: string | null;
          id?: string;
        };
        Relationships: [];
      };
      project_assignments: {
        Row: { id: string; project_id: string; user_id: string; assigned_by: string; created_at: string };
        Insert: { id?: string; project_id: string; user_id: string; assigned_by?: string; created_at?: string };
        Update: { id?: string; project_id?: string; user_id?: string; assigned_by?: string; created_at?: string };
        Relationships: [];
      };
      projects: {
        Row: {
          client_name: string | null;
          created_at: string;
          created_by: string | null;
          end_date: string | null;
          id: string;
          location: string | null;
          name: string;
          notes: string | null;
          start_date: string | null;
          status: string;
        };
        Insert: {
          client_name?: string | null;
          created_at?: string;
          created_by?: string | null;
          end_date?: string | null;
          id?: string;
          location?: string | null;
          name: string;
          notes?: string | null;
          start_date?: string | null;
          status?: string;
        };
        Update: {
          client_name?: string | null;
          created_at?: string;
          created_by?: string | null;
          end_date?: string | null;
          id?: string;
          location?: string | null;
          name?: string;
          notes?: string | null;
          start_date?: string | null;
          status?: string;
        };
        Relationships: [];
      };
      stage_events: {
        Row: {
          action: string;
          actor: string | null;
          created_at: string;
          from_status: Database["public"]["Enums"]["stage_status"] | null;
          id: string;
          note: string | null;
          stage_id: string;
          to_status: Database["public"]["Enums"]["stage_status"] | null;
        };
        Insert: {
          action: string;
          actor?: string | null;
          created_at?: string;
          from_status?: Database["public"]["Enums"]["stage_status"] | null;
          id?: string;
          note?: string | null;
          stage_id: string;
          to_status?: Database["public"]["Enums"]["stage_status"] | null;
        };
        Update: {
          action?: string;
          actor?: string | null;
          created_at?: string;
          from_status?: Database["public"]["Enums"]["stage_status"] | null;
          id?: string;
          note?: string | null;
          stage_id?: string;
          to_status?: Database["public"]["Enums"]["stage_status"] | null;
        };
        Relationships: [
          {
            foreignKeyName: "stage_events_stage_id_fkey";
            columns: ["stage_id"];
            isOneToOne: false;
            referencedRelation: "stages";
            referencedColumns: ["id"];
          },
        ];
      };
      stages: {
        Row: {
          amount: number;
          amount_type: Database["public"]["Enums"]["amount_type"];
          amount_value: number;
          created_at: string;
          id: string;
          name: string;
          seq: number;
          status: Database["public"]["Enums"]["stage_status"];
          target_quantity: number | null;
          work_id: string;
        };
        Insert: {
          amount?: number;
          amount_type?: Database["public"]["Enums"]["amount_type"];
          amount_value: number;
          created_at?: string;
          id?: string;
          name: string;
          seq: number;
          status?: Database["public"]["Enums"]["stage_status"];
          target_quantity?: number | null;
          work_id: string;
        };
        Update: {
          amount?: number;
          amount_type?: Database["public"]["Enums"]["amount_type"];
          amount_value?: number;
          created_at?: string;
          id?: string;
          name?: string;
          seq?: number;
          status?: Database["public"]["Enums"]["stage_status"];
          target_quantity?: number | null;
          work_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stages_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
        ];
      };
      user_roles: {
        Row: {
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
      work_progress_logs: {
        Row: {
          completed_quantity: number | null;
          created_at: string;
          created_by: string;
          id: string;
          notes: string;
          progress_date: string;
          progress_percent: number;
          photo_paths: string[];
          stage_id: string | null;
          work_id: string;
          verified: boolean;
          verified_at: string | null;
          verified_by: string | null;
        };
        Insert: {
          completed_quantity?: number | null;
          created_at?: string;
          created_by?: string;
          id?: string;
          notes: string;
          progress_date?: string;
          progress_percent: number;
          photo_paths?: string[];
          stage_id?: string | null;
          work_id: string;
          verified?: boolean;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          completed_quantity?: number | null;
          created_at?: string;
          created_by?: string;
          id?: string;
          notes?: string;
          progress_date?: string;
          progress_percent?: number;
          photo_paths?: string[];
          stage_id?: string | null;
          work_id?: string;
          verified?: boolean;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [];
      };
      work_categories: {
        Row: {
          created_at: string;
          id: string;
          name: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
        };
        Relationships: [];
      };
      works: {
        Row: {
          boq_active: boolean;
          boq_import_id: string | null;
          boq_item_key: string | null;
          boq_parent_item_key: string | null;
          boq_parent_quantity: number | null;
          boq_parent_title: string | null;
          boq_parent_unit: string | null;
          category_id: string | null;
          contract_amount: number;
          contractor_id: string;
          created_at: string;
          id: string;
          notes: string | null;
          payment_status: string;
          po_document_path: string | null;
          po_rate: number | null;
          project_id: string;
          quantity: number | null;
          sequential: boolean;
          title: string;
          unit: string | null;
          work_progress_status: string;
        };
        Insert: {
          boq_active?: boolean;
          boq_import_id?: string | null;
          boq_item_key?: string | null;
          boq_parent_item_key?: string | null;
          boq_parent_quantity?: number | null;
          boq_parent_title?: string | null;
          boq_parent_unit?: string | null;
          category_id?: string | null;
          contract_amount: number;
          contractor_id: string;
          created_at?: string;
          id?: string;
          notes?: string | null;
          payment_status?: string;
          po_document_path?: string | null;
          po_rate?: number | null;
          project_id: string;
          quantity?: number | null;
          sequential?: boolean;
          title: string;
          unit?: string | null;
          work_progress_status?: string;
        };
        Update: {
          boq_active?: boolean;
          boq_import_id?: string | null;
          boq_item_key?: string | null;
          boq_parent_item_key?: string | null;
          boq_parent_quantity?: number | null;
          boq_parent_title?: string | null;
          boq_parent_unit?: string | null;
          category_id?: string | null;
          contract_amount?: number;
          contractor_id?: string;
          created_at?: string;
          id?: string;
          notes?: string | null;
          payment_status?: string;
          po_document_path?: string | null;
          po_rate?: number | null;
          project_id?: string;
          quantity?: number | null;
          sequential?: boolean;
          title?: string;
          unit?: string | null;
          work_progress_status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "works_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "work_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "works_contractor_id_fkey";
            columns: ["contractor_id"];
            isOneToOne: false;
            referencedRelation: "contractors";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "works_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "works_boq_import_id_fkey";
            columns: ["boq_import_id"];
            isOneToOne: false;
            referencedRelation: "boq_imports";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      projects_access_view: { Row: Database["public"]["Tables"]["projects"]["Row"]; Relationships: [] };
      contractors_access_view: { Row: Database["public"]["Tables"]["contractors"]["Row"]; Relationships: [] };
      works_site_view: {
        Row: {
          id: string; project_id: string; category_id: string | null; contractor_id: string; title: string;
          quantity: number | null; unit: string | null; sequential: boolean; notes: string | null; created_at: string;
          boq_import_id: string | null; boq_item_key: string | null; boq_parent_item_key: string | null;
          boq_parent_title: string | null; boq_parent_quantity: number | null; boq_parent_unit: string | null;
          boq_active: boolean; work_progress_status: string; project_name: string; contractor_name: string;
          category_name: string | null; stages: Json;
        }; Relationships: [];
      };
      works_financial_view: {
        Row: {
          id: string; project_id: string; category_id: string | null; contractor_id: string; title: string;
          contract_amount: number; po_rate: number | null; po_document_path: string | null; quantity: number | null;
          unit: string | null; sequential: boolean; notes: string | null; created_at: string; boq_import_id: string | null;
          boq_item_key: string | null; boq_parent_item_key: string | null; boq_parent_title: string | null;
          boq_parent_quantity: number | null; boq_parent_unit: string | null; boq_active: boolean;
          work_progress_status: string; payment_status: string; project_name: string; contractor_name: string;
          category_name: string | null; stages: Json; reported_quantity: number | null; verified_quantity: number;
          earned_amount: number; paid_amount: number; advance_amount: number; last_paid_on: string | null;
          po_details: Json | null;
        }; Relationships: [];
      };
      work_stage_access_view: { Row: { is_advance: boolean; id: string; work_id: string; seq: number; name: string; amount_type: string | null; amount_value: number | null; amount: number | null; status: string; created_at: string; earned_amount: number | null; paid_amount: number | null; ready_to_pay: number | null; target_quantity: number | null; reported_quantity: number; verified_quantity: number; progress_percent: number }; Relationships: [] };
      work_progress_access_view: { Row: { id: string; work_id: string; progress_date: string; progress_percent: number; completed_quantity: number | null; notes: string; photo_paths: string[]; created_by: string; created_at: string; verified: boolean; verified_by: string | null; verified_at: string | null; stage_id: string | null; stage_name: string | null }; Relationships: [] };
      payments_access_view: { Row: { id: string; payment_type: string; stage_id: string | null; work_id: string; contractor_id: string; project_id: string; amount: number; paid_on: string; mode: string; reference: string | null; notes: string | null; paid_by: string; created_at: string; project_name: string; work_title: string; contractor_name: string }; Relationships: [] };
      boq_imports_access_view: { Row: Database["public"]["Tables"]["boq_imports"]["Row"]; Relationships: [] };
      boq_import_drafts_access_view: { Row: Database["public"]["Tables"]["boq_import_drafts"]["Row"]; Relationships: [] };
    };
    Functions: {
      confirm_boq_import: {
        Args: { _file_hash: string; _file_name: string; _items: Json; _project_id: string };
        Returns: Json;
      };
      approve_stage: {
        Args: { _note?: string; _stage_id: string };
        Returns: undefined;
      };
      can_manage_works: { Args: { _user_id: string }; Returns: boolean };
      create_work_from_po: {
        Args: { _category_id: string | null; _contract_amount: number; _contractor_id: string; _po_details: Json; _po_document_path: string; _project_id: string; _quantity: number; _stages: Json; _title: string; _unit: string };
        Returns: string;
      };
      create_contractor_work: {
        Args: { _category_id?: string | null; _contractor_id: string; _po_document_path?: string | null; _project_id: string; _quantity: number; _rate: number; _sequential?: boolean; _stage_count?: number; _title: string; _unit: string };
        Returns: string;
      };
      record_stage_payment: {
        Args: { _amount: number; _mode: string; _notes: string; _paid_on: string; _reference: string; _stage_id: string };
        Returns: string;
      };
      add_stage_remark: { Args: { _note: string; _stage_id: string }; Returns: undefined };
      delete_stage_remark: { Args: { _event_id: string }; Returns: undefined };
      admin_update_work: {
        Args: { _category_id: string | null; _contract_amount: number; _contractor_id: string; _quantity: number; _title: string; _unit: string; _work_id: string };
        Returns: undefined;
      };
      force_delete_work: { Args: { _work_id: string }; Returns: undefined };
      admin_update_payment: {
        Args: { _amount: number; _mode: string; _notes: string; _paid_on: string; _payment_id: string; _payment_type: string; _reference: string };
        Returns: undefined;
      };
      admin_delete_payment: { Args: { _payment_id: string }; Returns: undefined };
      admin_update_progress: { Args: { _date: string; _log_id: string; _notes: string; _quantity: number }; Returns: undefined };
      admin_delete_progress: { Args: { _log_id: string }; Returns: undefined };
      force_delete_project: {
        Args: { _project_id: string };
        Returns: undefined;
      };
      force_delete_contractor: {
        Args: { _contractor_id: string };
        Returns: undefined;
      };
      has_any_role: {
        Args: {
          _roles: Database["public"]["Enums"]["app_role"][];
          _user_id: string;
        };
        Returns: boolean;
      };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      is_member: { Args: { _user_id: string }; Returns: boolean };
      recompute_stage: { Args: { _stage_id: string }; Returns: undefined };
      record_work_payment: {
        Args: { _amount: number; _mode: string; _notes: string; _paid_on: string; _payment_type?: string; _reference: string; _work_id: string };
        Returns: string;
      };
      add_activity: {
        Args: { _action: string; _actor: string; _entity: string; _summary: string };
        Returns: undefined;
      };
      record_payment: {
        Args: {
          _amount?: number;
          _mode: string;
          _notes: string;
          _paid_on: string;
          _reference: string;
          _stage_id: string;
        };
        Returns: string;
      };
      verify_work_progress: { Args: { _log_id: string; _value: boolean }; Returns: undefined };
      reject_stage: {
        Args: { _note: string; _stage_id: string };
        Returns: undefined;
      };
      set_item_completed: {
        Args: { _item_id: string; _value: boolean };
        Returns: undefined;
      };
      set_item_verified: {
        Args: { _item_id: string; _value: boolean };
        Returns: undefined;
      };
      stage_conditions_met: { Args: { _stage_id: string }; Returns: boolean };
      stage_is_open: { Args: { _stage_id: string }; Returns: boolean };
    };
    Enums: {
      amount_type: "fixed" | "percent";
      app_role: "admin" | "project_manager" | "supervisor" | "accounts" | "ceo" | "super_admin" | "head_operations" | "purchaser" | "accountant" | "design" | "site_supervisor";
      stage_status: "pending" | "eligible" | "approved" | "paid" | "rejected";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      amount_type: ["fixed", "percent"],
      app_role: ["admin", "project_manager", "supervisor", "accounts", "ceo"],
      stage_status: ["pending", "eligible", "approved", "paid", "rejected"],
    },
  },
} as const;
