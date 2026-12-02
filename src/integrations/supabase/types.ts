export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          created_at: string
          details: Json | null
          id: number
          record_id: string | null
          table_name: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          details?: Json | null
          id?: never
          record_id?: string | null
          table_name: string
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          details?: Json | null
          id?: never
          record_id?: string | null
          table_name?: string
          user_id?: string | null
        }
        Relationships: []
      }
      branches: {
        Row: {
          address: string | null
          created_at: string
          id: string
          name: string
          phone: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          id?: string
          name: string
          phone?: string | null
        }
        Update: {
          address?: string | null
          created_at?: string
          id?: string
          name?: string
          phone?: string | null
        }
        Relationships: []
      }
      cash_accounts: {
        Row: {
          active: boolean
          balance: number
          created_at: string
          id: string
          kind: string
          name: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          balance?: number
          created_at?: string
          id?: string
          kind?: string
          name: string
        }
        Update: {
          active?: boolean
          balance?: number
          created_at?: string
          id?: string
          kind?: string
          name?: string
        }
        Relationships: []
      }
      cash_movements: {
        Row: {
          account_id: string
          amount: number
          cancelled_at: string | null
          category: string
          created_at: string
          created_by: string | null
          description: string | null
          direction: string
          document_no: string | null
          due_date: string | null
          id: string
          ref_id: string | null
          ref_type: string | null
          supplier_id: string | null
        }
        ComputedFields: never
        Insert: {
          account_id: string
          amount: number
          cancelled_at?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          direction: string
          document_no?: string | null
          due_date?: string | null
          id?: string
          ref_id?: string | null
          ref_type?: string | null
          supplier_id?: string | null
        }
        Update: {
          account_id?: string
          amount?: number
          cancelled_at?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          direction?: string
          document_no?: string | null
          due_date?: string | null
          id?: string
          ref_id?: string | null
          ref_type?: string | null
          supplier_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cash_movements_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "cash_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cash_movements_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      customer_groups: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      customer_ledger: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          customer_id: string
          description: string | null
          entry_type: string
          id: string
          payment_id: string | null
          sale_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          customer_id: string
          description?: string | null
          entry_type: string
          id?: string
          payment_id?: string | null
          sale_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          customer_id?: string
          description?: string | null
          entry_type?: string
          id?: string
          payment_id?: string | null
          sale_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_ledger_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_ledger_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_ledger_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          active: boolean
          address: string | null
          balance: number
          branch_id: string | null
          city: string | null
          country: string | null
          created_at: string
          created_by: string | null
          district: string | null
          email: string | null
          full_name: string
          group_id: string | null
          id: string
          notes: string | null
          phone: string | null
          phone2: string | null
          tax_no: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address?: string | null
          balance?: number
          branch_id?: string | null
          city?: string | null
          country?: string | null
          created_at?: string
          created_by?: string | null
          district?: string | null
          email?: string | null
          full_name: string
          group_id?: string | null
          id?: string
          notes?: string | null
          phone?: string | null
          phone2?: string | null
          tax_no?: string | null
        }
        Update: {
          active?: boolean
          address?: string | null
          balance?: number
          branch_id?: string | null
          city?: string | null
          country?: string | null
          created_at?: string
          created_by?: string | null
          district?: string | null
          email?: string | null
          full_name?: string
          group_id?: string | null
          id?: string
          notes?: string | null
          phone?: string | null
          phone2?: string | null
          tax_no?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "customer_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      deliveries: {
        Row: {
          created_at: string
          delivered_by: string | null
          id: string
          note: string | null
          quantity: number
          sale_id: string
          sale_item_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivered_by?: string | null
          id?: string
          note?: string | null
          quantity: number
          sale_id: string
          sale_item_id: string
        }
        Update: {
          created_at?: string
          delivered_by?: string | null
          id?: string
          note?: string | null
          quantity?: number
          sale_id?: string
          sale_item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deliveries_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deliveries_sale_item_id_fkey"
            columns: ["sale_item_id"]
            isOneToOne: false
            referencedRelation: "sale_items"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_feedback: {
        Row: {
          comment: string
          created_at: string
          rating: number
          sale_id: string
        }
        ComputedFields: never
        Insert: {
          comment?: string
          created_at?: string
          rating: number
          sale_id: string
        }
        Update: {
          comment?: string
          created_at?: string
          rating?: number
          sale_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_feedback_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_categories: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      finance_transfers: {
        Row: {
          amount: number
          cancelled_at: string | null
          created_at: string
          created_by: string
          description: string
          id: string
          source_id: string
          source_kind: string
          target_id: string
          target_kind: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          cancelled_at?: string | null
          created_at?: string
          created_by?: string
          description: string
          id?: string
          source_id: string
          source_kind: string
          target_id: string
          target_kind: string
        }
        Update: {
          amount?: number
          cancelled_at?: string | null
          created_at?: string
          created_by?: string
          description?: string
          id?: string
          source_id?: string
          source_kind?: string
          target_id?: string
          target_kind?: string
        }
        Relationships: []
      }
      installments: {
        Row: {
          amount: number
          created_at: string
          customer_id: string
          due_date: string
          id: string
          paid: boolean
          sale_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          customer_id: string
          due_date: string
          id?: string
          paid?: boolean
          sale_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          customer_id?: string
          due_date?: string
          id?: string
          paid?: boolean
          sale_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "installments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "installments_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      messaging_settings: {
        Row: {
          id: boolean
          updated_at: string
          whatsapp_phone: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          updated_at?: string
          whatsapp_phone: string
        }
        Update: {
          id?: boolean
          updated_at?: string
          whatsapp_phone?: string
        }
        Relationships: []
      }
      order_status_history: {
        Row: {
          changed_by: string | null
          created_at: string
          id: string
          sale_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          id?: string
          sale_id: string
          status: string
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          id?: string
          sale_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_status_history_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          account_id: string | null
          amount: number
          cancelled_at: string | null
          created_at: string
          created_by: string | null
          customer_id: string
          direction: string
          id: string
          method: string
          note: string | null
          sale_id: string | null
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount: number
          cancelled_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id: string
          direction?: string
          id?: string
          method: string
          note?: string | null
          sale_id?: string | null
        }
        Update: {
          account_id?: string | null
          amount?: number
          cancelled_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string
          direction?: string
          id?: string
          method?: string
          note?: string | null
          sale_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "cash_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      product_set_items: {
        Row: {
          component_id: string
          id: string
          quantity: number
          set_id: string
        }
        ComputedFields: never
        Insert: {
          component_id: string
          id?: string
          quantity?: number
          set_id: string
        }
        Update: {
          component_id?: string
          id?: string
          quantity?: number
          set_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_set_items_component_id_fkey"
            columns: ["component_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_set_items_set_id_fkey"
            columns: ["set_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      production_lines: {
        Row: {
          created_at: string
          deadline: string
          id: string
          procurement_quantity: number
          production_id: string | null
          sale_item_id: string
          specifications: string
          supplier_id: string
          unit_cost: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deadline: string
          id?: string
          procurement_quantity?: number
          production_id?: string | null
          sale_item_id: string
          specifications?: string
          supplier_id: string
          unit_cost: number
        }
        Update: {
          created_at?: string
          deadline?: string
          id?: string
          procurement_quantity?: number
          production_id?: string | null
          sale_item_id?: string
          specifications?: string
          supplier_id?: string
          unit_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "production_lines_production_id_fkey"
            columns: ["production_id"]
            isOneToOne: false
            referencedRelation: "production_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_lines_sale_item_id_fkey"
            columns: ["sale_item_id"]
            isOneToOne: true
            referencedRelation: "sale_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_lines_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      production_orders: {
        Row: {
          accepted_at: string | null
          created_at: string
          id: string
          purchase_id: string
          ready_at: string | null
          response_note: string | null
          sale_id: string
          state: string
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          id?: string
          purchase_id: string
          ready_at?: string | null
          response_note?: string | null
          sale_id: string
          state?: string
          supplier_id: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          id?: string
          purchase_id?: string
          ready_at?: string | null
          response_note?: string | null
          sale_id?: string
          state?: string
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_orders_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: true
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_orders_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          active: boolean
          barcode: string | null
          brand: string | null
          category_id: string | null
          code: string
          color: string | null
          created_at: string
          dimensions: string | null
          fabric: string | null
          id: string
          image_url: string | null
          is_set: boolean
          min_stock: number
          model: string | null
          name: string
          notes: string | null
          purchase_price: number
          sale_price: number
          supplier_id: string | null
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          barcode?: string | null
          brand?: string | null
          category_id?: string | null
          code: string
          color?: string | null
          created_at?: string
          dimensions?: string | null
          fabric?: string | null
          id?: string
          image_url?: string | null
          is_set?: boolean
          min_stock?: number
          model?: string | null
          name: string
          notes?: string | null
          purchase_price?: number
          sale_price?: number
          supplier_id?: string | null
          vat_rate?: number
        }
        Update: {
          active?: boolean
          barcode?: string | null
          brand?: string | null
          category_id?: string | null
          code?: string
          color?: string | null
          created_at?: string
          dimensions?: string | null
          fabric?: string | null
          id?: string
          image_url?: string | null
          is_set?: boolean
          min_stock?: number
          model?: string | null
          name?: string
          notes?: string | null
          purchase_price?: number
          sale_price?: number
          supplier_id?: string | null
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          active: boolean
          branch_id: string | null
          created_at: string
          email: string | null
          full_name: string
          id: string
          nav_order: string[] | null
          phone: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          branch_id?: string | null
          created_at?: string
          email?: string | null
          full_name?: string
          id: string
          nav_order?: string[] | null
          phone?: string | null
        }
        Update: {
          active?: boolean
          branch_id?: string | null
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          nav_order?: string[] | null
          phone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_items: {
        Row: {
          id: string
          product_id: string
          purchase_id: string
          quantity: number
          unit_cost: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          product_id: string
          purchase_id: string
          quantity: number
          unit_cost?: number
        }
        Update: {
          id?: string
          product_id?: string
          purchase_id?: string
          quantity?: number
          unit_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_items_purchase_id_fkey"
            columns: ["purchase_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_orders: {
        Row: {
          archived_at: string | null
          created_at: string
          created_by: string | null
          doc_no: number
          expected_date: string | null
          id: string
          invoice_no: string | null
          notes: string | null
          received_at: string | null
          status: string
          supplier_approval_required: boolean
          supplier_approved_at: string | null
          supplier_id: string
          total: number
          warehouse_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          doc_no?: number
          expected_date?: string | null
          id?: string
          invoice_no?: string | null
          notes?: string | null
          received_at?: string | null
          status?: string
          supplier_approval_required?: boolean
          supplier_approved_at?: string | null
          supplier_id: string
          total?: number
          warehouse_id: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          doc_no?: number
          expected_date?: string | null
          id?: string
          invoice_no?: string | null
          notes?: string | null
          received_at?: string | null
          status?: string
          supplier_approval_required?: boolean
          supplier_approved_at?: string | null
          supplier_id?: string
          total?: number
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_orders_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_items: {
        Row: {
          delivered_qty: number
          description: string | null
          discount_pct: number
          id: string
          line_total: number
          product_id: string
          quantity: number
          sale_id: string
          shipped_qty: number
          unit_price: number
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          delivered_qty?: number
          description?: string | null
          discount_pct?: number
          id?: string
          line_total?: number
          product_id: string
          quantity?: number
          sale_id: string
          shipped_qty?: number
          unit_price?: number
          vat_rate?: number
        }
        Update: {
          delivered_qty?: number
          description?: string | null
          discount_pct?: number
          id?: string
          line_total?: number
          product_id?: string
          quantity?: number
          sale_id?: string
          shipped_qty?: number
          unit_price?: number
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "sale_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sale_items_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      sale_workflows: {
        Row: {
          created_at: string
          customer_approved_at: string | null
          sale_id: string
          shipment_approved_at: string | null
          stock_issued_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_approved_at?: string | null
          sale_id: string
          shipment_approved_at?: string | null
          stock_issued_at?: string | null
        }
        Update: {
          created_at?: string
          customer_approved_at?: string | null
          sale_id?: string
          shipment_approved_at?: string | null
          stock_issued_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sale_workflows_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: true
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      sales: {
        Row: {
          actual_delivery_date: string | null
          archived_at: string | null
          assembly_done: boolean
          assembly_fee: number
          assembly_required: boolean
          assigned_to: string | null
          branch_id: string | null
          confirmed_at: string | null
          created_at: string
          created_by: string | null
          customer_approval_required: boolean
          customer_id: string | null
          delivery_address: string | null
          delivery_date: string | null
          discount: number
          doc_no: number
          doc_type: string
          due_date: string | null
          id: string
          manual_procurement: boolean
          notes: string | null
          paid: number
          sale_kind: string
          shipping_fee: number
          status: string
          subtotal: number
          supplier_approval_required: boolean
          total: number
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          actual_delivery_date?: string | null
          archived_at?: string | null
          assembly_done?: boolean
          assembly_fee?: number
          assembly_required?: boolean
          assigned_to?: string | null
          branch_id?: string | null
          confirmed_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_approval_required?: boolean
          customer_id?: string | null
          delivery_address?: string | null
          delivery_date?: string | null
          discount?: number
          doc_no?: number
          doc_type?: string
          due_date?: string | null
          id?: string
          manual_procurement?: boolean
          notes?: string | null
          paid?: number
          sale_kind?: string
          shipping_fee?: number
          status?: string
          subtotal?: number
          supplier_approval_required?: boolean
          total?: number
          warehouse_id?: string | null
        }
        Update: {
          actual_delivery_date?: string | null
          archived_at?: string | null
          assembly_done?: boolean
          assembly_fee?: number
          assembly_required?: boolean
          assigned_to?: string | null
          branch_id?: string | null
          confirmed_at?: string | null
          created_at?: string
          created_by?: string | null
          customer_approval_required?: boolean
          customer_id?: string | null
          delivery_address?: string | null
          delivery_date?: string | null
          discount?: number
          doc_no?: number
          doc_type?: string
          due_date?: string | null
          id?: string
          manual_procurement?: boolean
          notes?: string | null
          paid?: number
          sale_kind?: string
          shipping_fee?: number
          status?: string
          subtotal?: number
          supplier_approval_required?: boolean
          total?: number
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      service_records: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          description: string
          id: string
          kind: string
          processed_at: string | null
          product_id: string | null
          quantity: number
          refund_amount: number
          resolution: string | null
          sale_id: string | null
          status: string
          warehouse_id: string | null
          warranty_until: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          description: string
          id?: string
          kind?: string
          processed_at?: string | null
          product_id?: string | null
          quantity?: number
          refund_amount?: number
          resolution?: string | null
          sale_id?: string | null
          status?: string
          warehouse_id?: string | null
          warranty_until?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          description?: string
          id?: string
          kind?: string
          processed_at?: string | null
          product_id?: string | null
          quantity?: number
          refund_amount?: number
          resolution?: string | null
          sale_id?: string | null
          status?: string
          warehouse_id?: string | null
          warranty_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_records_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_records_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_records_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_records_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      stock: {
        Row: {
          product_id: string
          quantity: number
          warehouse_id: string
        }
        ComputedFields: never
        Insert: {
          product_id: string
          quantity?: number
          warehouse_id: string
        }
        Update: {
          product_id?: string
          quantity?: number
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_count_lines: {
        Row: {
          count_id: string
          counted: number | null
          expected: number
          id: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          count_id: string
          counted?: number | null
          expected?: number
          id?: string
          product_id: string
        }
        Update: {
          count_id?: string
          counted?: number | null
          expected?: number
          id?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_count_lines_count_id_fkey"
            columns: ["count_id"]
            isOneToOne: false
            referencedRelation: "stock_counts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_lines_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_counts: {
        Row: {
          closed_at: string | null
          created_at: string
          created_by: string | null
          id: string
          note: string | null
          status: string
          warehouse_id: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          status?: string
          warehouse_id: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          status?: string
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_counts_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          movement_type: string
          note: string | null
          product_id: string
          quantity: number
          ref_id: string | null
          ref_type: string | null
          warehouse_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          movement_type: string
          note?: string | null
          product_id: string
          quantity: number
          ref_id?: string | null
          ref_type?: string | null
          warehouse_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          movement_type?: string
          note?: string | null
          product_id?: string
          quantity?: number
          ref_id?: string | null
          ref_type?: string | null
          warehouse_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_balance_adjustments: {
        Row: {
          amount: number
          created_at: string
          created_by: string
          description: string
          direction: string
          id: string
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string
          description: string
          direction: string
          id?: string
          supplier_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string
          description?: string
          direction?: string
          id?: string
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_balance_adjustments_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_payments: {
        Row: {
          account_id: string
          amount: number
          cancelled_at: string | null
          created_at: string
          created_by: string | null
          direction: string
          id: string
          note: string | null
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          amount: number
          cancelled_at?: string | null
          created_at?: string
          created_by?: string | null
          direction?: string
          id?: string
          note?: string | null
          supplier_id: string
        }
        Update: {
          account_id?: string
          amount?: number
          cancelled_at?: string | null
          created_at?: string
          created_by?: string | null
          direction?: string
          id?: string
          note?: string | null
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_payments_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "cash_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_payments_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      suppliers: {
        Row: {
          active: boolean
          address: string | null
          balance: number
          contact_name: string | null
          created_at: string
          email: string | null
          id: string
          name: string
          notes: string | null
          phone: string | null
          tax_no: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address?: string | null
          balance?: number
          contact_name?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name: string
          notes?: string | null
          phone?: string | null
          tax_no?: string | null
        }
        Update: {
          active?: boolean
          address?: string | null
          balance?: number
          contact_name?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          notes?: string | null
          phone?: string | null
          tax_no?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      warehouses: {
        Row: {
          address: string | null
          branch_id: string | null
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          branch_id?: string | null
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          address?: string | null
          branch_id?: string | null
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "warehouses_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_links: {
        Row: {
          audience: string
          created_at: string
          expires_at: string
          id: string
          production_id: string | null
          revoked_at: string | null
          sale_id: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          audience: string
          created_at?: string
          expires_at: string
          id?: string
          production_id?: string | null
          revoked_at?: string | null
          sale_id: string
          token_hash: string
        }
        Update: {
          audience?: string
          created_at?: string
          expires_at?: string
          id?: string
          production_id?: string | null
          revoked_at?: string | null
          sale_id?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_links_production_id_fkey"
            columns: ["production_id"]
            isOneToOne: false
            referencedRelation: "production_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_links_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_messages: {
        Row: {
          author: string
          body: string
          created_at: string
          created_by: string | null
          id: string
          sale_id: string
        }
        ComputedFields: never
        Insert: {
          author: string
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          sale_id: string
        }
        Update: {
          author?: string
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          sale_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_messages_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      archive_document: {
        Args: { _archive?: boolean; _id: string; _kind: string }
        Returns: undefined
      }
      can_any: {
        Args: { _roles: Database["public"]["Enums"]["app_role"][] }
        Returns: boolean
      }
      cancel_order: {
        Args: { _id: string; _reason: string }
        Returns: undefined
      }
      cancel_payment: {
        Args: { _id: string; _kind: string }
        Returns: undefined
      }
      close_stock_count: { Args: { _id: string }; Returns: undefined }
      confirm_sale: { Args: { _as?: string; _id: string }; Returns: undefined }
      convert_production: { Args: { _sale: string }; Returns: undefined }
      create_customer_workflow_link: {
        Args: { _hash: string; _sale: string }
        Returns: undefined
      }
      create_workflow_link: {
        Args: { _hash: string; _production: string; _sale: string }
        Returns: undefined
      }
      ensure_sale_procurement: { Args: { _sale: string }; Returns: undefined }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_staff: { Args: { _user_id: string }; Returns: boolean }
      order_production_line: { Args: { _line: string }; Returns: string }
      post_finance_transfer: {
        Args: {
          _amount: number
          _description: string
          _source_id: string
          _source_kind: string
          _target_id: string
          _target_kind: string
        }
        Returns: string
      }
      prepare_production: {
        Args: { _lines: Json; _sale: string }
        Returns: undefined
      }
      process_return: { Args: { _id: string }; Returns: undefined }
      recalc_sale: { Args: { _id: string }; Returns: undefined }
      receive_purchase: {
        Args: { _id: string; _invoice: string }
        Returns: undefined
      }
      revise_cash_movement: {
        Args: {
          _account: string
          _amount: number
          _cancel?: boolean
          _category: string
          _description: string
          _direction: string
          _document?: string
          _due?: string
          _id: string
          _supplier?: string
        }
        Returns: undefined
      }
      revise_order: {
        Args: { _header: Json; _id: string; _items: Json }
        Returns: undefined
      }
      revise_order_full: {
        Args: { _header: Json; _id: string; _items: Json; _payments?: Json }
        Returns: undefined
      }
      revise_payment: {
        Args: { _amount: number; _date: string; _id: string; _kind: string }
        Returns: undefined
      }
      revise_transfer: {
        Args: {
          _amount: number
          _cancel?: boolean
          _description: string
          _id: string
        }
        Returns: undefined
      }
      sale_issued_qty: {
        Args: { _pid: string; _sale: string }
        Returns: number
      }
      sale_shortages: {
        Args: { _sale: string }
        Returns: {
          quantity: number
          sale_item_id: string
        }[]
      }
      save_sale_document: {
        Args: { _as: string; _header: Json; _items: Json; _payments?: Json }
        Returns: string
      }
      set_approval_requirement: {
        Args: { _audience: string; _required: boolean; _sale: string }
        Returns: undefined
      }
      set_cash_movement_date: {
        Args: { _date: string; _id: string }
        Returns: undefined
      }
      set_manual_procurement: {
        Args: { _manual: boolean; _sale: string }
        Returns: undefined
      }
      set_order_status: {
        Args: { _id: string; _status: string }
        Returns: undefined
      }
      set_payment_entry_date: {
        Args: { _date: string; _id: string; _kind: string }
        Returns: undefined
      }
      set_purchase_approval: {
        Args: { _approve?: boolean; _purchase: string; _required: boolean }
        Returns: undefined
      }
      set_supplier_order_approval: {
        Args: { _production: string; _required: boolean }
        Returns: undefined
      }
      set_transfer_date: {
        Args: { _date: string; _id: string }
        Returns: undefined
      }
      ship_sale_items: {
        Args: { _items: Json; _sale: string }
        Returns: undefined
      }
      start_stock_count: {
        Args: { _note: string; _warehouse: string }
        Returns: string
      }
      store_workflow_action: {
        Args: { _action: string; _body?: string; _sale: string }
        Returns: undefined
      }
      transfer_stock: {
        Args: {
          _from: string
          _note: string
          _product: string
          _qty: number
          _to: string
        }
        Returns: undefined
      }
      workflow_portal: {
        Args: {
          _action?: string
          _body?: string
          _hash: string
          _rating?: number
        }
        Returns: Json
      }
    }
    Enums: {
      app_role: "admin" | "sales" | "warehouse" | "accounting"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "sales", "warehouse", "accounting"],
    },
  },
} as const
