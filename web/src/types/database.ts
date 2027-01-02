
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "achievements": {
                  Row: {
                    "badge_icon": string,"code": string,"created_at": string,"description": string,"id": string,"metric": string,"reward_coins": number,"reward_xp": number,"target": number,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "badge_icon": string,"code": string,"created_at"?: string,"description": string,"id"?: string,"metric": string,"reward_coins"?: number,"reward_xp"?: number,"target": number,"title": string
                  }
                  Update: {
                    "badge_icon"?: string,"code"?: string,"created_at"?: string,"description"?: string,"id"?: string,"metric"?: string,"reward_coins"?: number,"reward_xp"?: number,"target"?: number,"title"?: string
                  }
                  Relationships: [
                    
                  ]
                },"card_ownership": {
                  Row: {
                    "acquired_at": string,"acquired_via": Database["public"]['Enums']["acquisition_source"],"card_id": string,"coin_transaction_id": number | null,"id": string,"pack_opening_id": string | null,"pack_position": number | null,"upgrade_level": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "acquired_at"?: string,"acquired_via": Database["public"]['Enums']["acquisition_source"],"card_id": string,"coin_transaction_id"?: number | null,"id"?: string,"pack_opening_id"?: string | null,"pack_position"?: number | null,"upgrade_level"?: number,"user_id": string
                  }
                  Update: {
                    "acquired_at"?: string,"acquired_via"?: Database["public"]['Enums']["acquisition_source"],"card_id"?: string,"coin_transaction_id"?: number | null,"id"?: string,"pack_opening_id"?: string | null,"pack_position"?: number | null,"upgrade_level"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "card_ownership_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "card_catalog"
      referencedColumns: ["card_id"]
    },{
      foreignKeyName: "card_ownership_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "my_collection"
      referencedColumns: ["card_id"]
    },{
      foreignKeyName: "card_ownership_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "player_cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_ownership_coin_transaction_id_fkey"
      columns: ["coin_transaction_id"]
isOneToOne: true
      referencedRelation: "coin_transactions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_ownership_pack_opening_id_fkey"
      columns: ["pack_opening_id"]
isOneToOne: false
      referencedRelation: "pack_openings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_ownership_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"card_pack_odds": {
                  Row: {
                    "pack_id": string,"rarity": Database["public"]['Enums']["card_rarity"],"weight": number
                  }
                  ComputedFields: never
                  Insert: {
                    "pack_id": string,"rarity": Database["public"]['Enums']["card_rarity"],"weight": number
                  }
                  Update: {
                    "pack_id"?: string,"rarity"?: Database["public"]['Enums']["card_rarity"],"weight"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "card_pack_odds_pack_id_fkey"
      columns: ["pack_id"]
isOneToOne: false
      referencedRelation: "card_packs"
      referencedColumns: ["id"]
    }
                  ]
                },"card_packs": {
                  Row: {
                    "cards_per_pack": number,"code": string,"created_at": string,"daily_limit": number,"description": string,"guaranteed_rarity": Database["public"]['Enums']["card_rarity"] | null,"id": string,"is_active": boolean,"name": string,"price": number,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cards_per_pack": number,"code": string,"created_at"?: string,"daily_limit"?: number,"description": string,"guaranteed_rarity"?: Database["public"]['Enums']["card_rarity"] | null,"id"?: string,"is_active"?: boolean,"name": string,"price": number,"sort_order"?: number
                  }
                  Update: {
                    "cards_per_pack"?: number,"code"?: string,"created_at"?: string,"daily_limit"?: number,"description"?: string,"guaranteed_rarity"?: Database["public"]['Enums']["card_rarity"] | null,"id"?: string,"is_active"?: boolean,"name"?: string,"price"?: number,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"career_matches": {
                  Row: {
                    "assists": number,"goals": number,"match_id": string,"motm": boolean,"player_id": string,"rating": number | null,"user_id": string,"xp": number
                  }
                  ComputedFields: never
                  Insert: {
                    "assists"?: number,"goals"?: number,"match_id": string,"motm"?: boolean,"player_id": string,"rating"?: number | null,"user_id": string,"xp"?: number
                  }
                  Update: {
                    "assists"?: number,"goals"?: number,"match_id"?: string,"motm"?: boolean,"player_id"?: string,"rating"?: number | null,"user_id"?: string,"xp"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "career_matches_match_id_fkey"
      columns: ["match_id"]
isOneToOne: true
      referencedRelation: "matches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "career_matches_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "career_players"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "career_matches_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"career_players": {
                  Row: {
                    "boots": number,"build": number,"created_at": string,"defending": number,"dribbling": number,"foot": Database["public"]['Enums']["preferred_foot"],"head": number,"height": number,"id": string,"name": string,"pace": number,"passing": number,"physicality": number,"points_spent": number,"position": Database["public"]['Enums']["player_position"],"shirt_number": number,"shooting": number,"style": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "boots": number,"build": number,"created_at"?: string,"defending": number,"dribbling": number,"foot": Database["public"]['Enums']["preferred_foot"],"head": number,"height": number,"id"?: string,"name": string,"pace": number,"passing": number,"physicality": number,"points_spent"?: number,"position": Database["public"]['Enums']["player_position"],"shirt_number": number,"shooting": number,"style": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "boots"?: number,"build"?: number,"created_at"?: string,"defending"?: number,"dribbling"?: number,"foot"?: Database["public"]['Enums']["preferred_foot"],"head"?: number,"height"?: number,"id"?: string,"name"?: string,"pace"?: number,"passing"?: number,"physicality"?: number,"points_spent"?: number,"position"?: Database["public"]['Enums']["player_position"],"shirt_number"?: number,"shooting"?: number,"style"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "career_players_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"challenges": {
                  Row: {
                    "code": string,"created_at": string,"description": string,"id": string,"is_active": boolean,"metric": string,"period": Database["public"]['Enums']["challenge_period"],"reward_coins": number,"reward_xp": number,"target": number,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"description": string,"id"?: string,"is_active"?: boolean,"metric": string,"period": Database["public"]['Enums']["challenge_period"],"reward_coins"?: number,"reward_xp"?: number,"target": number,"title": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"description"?: string,"id"?: string,"is_active"?: boolean,"metric"?: string,"period"?: Database["public"]['Enums']["challenge_period"],"reward_coins"?: number,"reward_xp"?: number,"target"?: number,"title"?: string
                  }
                  Relationships: [
                    
                  ]
                },"coin_transactions": {
                  Row: {
                    "amount": number,"balance_after": number,"created_at": string,"id": number,"idempotency_key": string,"reference_id": string | null,"reference_type": string | null,"tx_type": Database["public"]['Enums']["coin_tx_type"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"balance_after": number,"created_at"?: string,"id"?: never,"idempotency_key": string,"reference_id"?: string | null,"reference_type"?: string | null,"tx_type": Database["public"]['Enums']["coin_tx_type"],"user_id": string
                  }
                  Update: {
                    "amount"?: number,"balance_after"?: number,"created_at"?: string,"id"?: never,"idempotency_key"?: string,"reference_id"?: string | null,"reference_type"?: string | null,"tx_type"?: Database["public"]['Enums']["coin_tx_type"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "coin_transactions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "wallets"
      referencedColumns: ["user_id"]
    }
                  ]
                },"crew_matches": {
                  Row: {
                    "about": NonNullable<Json>,"crew_id": string | null,"fixture": NonNullable<Json>,"id": string,"players": (string)[],"settled_at": string | null,"started_at": string,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "about": NonNullable<Json>,"crew_id"?: string | null,"fixture": NonNullable<Json>,"id"?: string,"players": (string)[],"settled_at"?: string | null,"started_at"?: string,"version": string
                  }
                  Update: {
                    "about"?: NonNullable<Json>,"crew_id"?: string | null,"fixture"?: NonNullable<Json>,"id"?: string,"players"?: (string)[],"settled_at"?: string | null,"started_at"?: string,"version"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "crew_matches_crew_id_fkey"
      columns: ["crew_id"]
isOneToOne: false
      referencedRelation: "crews"
      referencedColumns: ["id"]
    }
                  ]
                },"crew_members": {
                  Row: {
                    "crew_id": string,"joined_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "crew_id": string,"joined_at"?: string,"user_id": string
                  }
                  Update: {
                    "crew_id"?: string,"joined_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "crew_members_crew_id_fkey"
      columns: ["crew_id"]
isOneToOne: false
      referencedRelation: "crews"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "crew_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"crews": {
                  Row: {
                    "closed_at": string | null,"code": string,"created_at": string,"difficulty": string,"format": string,"host_id": string,"id": string,"minutes": number
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_at"?: string | null,"code"?: string,"created_at"?: string,"difficulty": string,"format": string,"host_id": string,"id"?: string,"minutes": number
                  }
                  Update: {
                    "closed_at"?: string | null,"code"?: string,"created_at"?: string,"difficulty"?: string,"format"?: string,"host_id"?: string,"id"?: string,"minutes"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "crews_host_id_fkey"
      columns: ["host_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"formation_slots": {
                  Row: {
                    "formation": Database["public"]['Enums']["formation_code"],"position": Database["public"]['Enums']["player_position"],"slot": number,"x": number,"y": number
                  }
                  ComputedFields: never
                  Insert: {
                    "formation": Database["public"]['Enums']["formation_code"],"position": Database["public"]['Enums']["player_position"],"slot": number,"x": number,"y": number
                  }
                  Update: {
                    "formation"?: Database["public"]['Enums']["formation_code"],"position"?: Database["public"]['Enums']["player_position"],"slot"?: number,"x"?: number,"y"?: number
                  }
                  Relationships: [
                    
                  ]
                },"friend_codes": {
                  Row: {
                    "code": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code"?: string,"user_id": string
                  }
                  Update: {
                    "code"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "friend_codes_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"friend_invites": {
                  Row: {
                    "created_at": string,"crew_id": string | null,"from_id": string,"id": string,"league_id": string | null,"to_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"crew_id"?: string | null,"from_id": string,"id"?: string,"league_id"?: string | null,"to_id": string
                  }
                  Update: {
                    "created_at"?: string,"crew_id"?: string | null,"from_id"?: string,"id"?: string,"league_id"?: string | null,"to_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "friend_invites_crew_id_fkey"
      columns: ["crew_id"]
isOneToOne: false
      referencedRelation: "crews"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "friend_invites_from_id_fkey"
      columns: ["from_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "friend_invites_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "leagues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "friend_invites_to_id_fkey"
      columns: ["to_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"friend_requests": {
                  Row: {
                    "created_at": string,"declined_at": string | null,"ended": boolean,"from_id": string,"to_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"declined_at"?: string | null,"ended"?: boolean,"from_id": string,"to_id": string
                  }
                  Update: {
                    "created_at"?: string,"declined_at"?: string | null,"ended"?: boolean,"from_id"?: string,"to_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "friend_requests_from_id_fkey"
      columns: ["from_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "friend_requests_to_id_fkey"
      columns: ["to_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"friendships": {
                  Row: {
                    "created_at": string,"user_a": string,"user_b": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"user_a": string,"user_b": string
                  }
                  Update: {
                    "created_at"?: string,"user_a"?: string,"user_b"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "friendships_user_a_fkey"
      columns: ["user_a"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "friendships_user_b_fkey"
      columns: ["user_b"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"league_members": {
                  Row: {
                    "joined_at": string,"league_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "joined_at"?: string,"league_id": string,"user_id": string
                  }
                  Update: {
                    "joined_at"?: string,"league_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "league_members_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "leagues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "league_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"league_messages": {
                  Row: {
                    "body": string,"created_at": string,"id": number,"league_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"id"?: never,"league_id": string,"user_id": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"id"?: never,"league_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "league_messages_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "leagues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "league_messages_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"league_reads": {
                  Row: {
                    "league_id": string,"read_id": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "league_id": string,"read_id"?: number,"user_id": string
                  }
                  Update: {
                    "league_id"?: string,"read_id"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "league_reads_league_id_user_id_fkey"
      columns: ["league_id","user_id"]
isOneToOne: true
      referencedRelation: "league_members"
      referencedColumns: ["league_id","user_id"]
    }
                  ]
                },"leagues": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"owner_id": string,"rules": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"owner_id": string,"rules": NonNullable<Json>
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"owner_id"?: string,"rules"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "leagues_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"live_matches": {
                  Row: {
                    "about": NonNullable<Json>,"fixture": NonNullable<Json>,"guest_id": string,"guest_saw": Json | null,"guest_tape": string | null,"host_id": string,"host_saw": Json | null,"host_tape": string | null,"id": string,"league_id": string | null,"outcome": string | null,"room_id": string | null,"started_at": string,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "about": NonNullable<Json>,"fixture": NonNullable<Json>,"guest_id": string,"guest_saw"?: Json | null,"guest_tape"?: string | null,"host_id": string,"host_saw"?: Json | null,"host_tape"?: string | null,"id"?: string,"league_id"?: string | null,"outcome"?: string | null,"room_id"?: string | null,"started_at"?: string,"version": string
                  }
                  Update: {
                    "about"?: NonNullable<Json>,"fixture"?: NonNullable<Json>,"guest_id"?: string,"guest_saw"?: Json | null,"guest_tape"?: string | null,"host_id"?: string,"host_saw"?: Json | null,"host_tape"?: string | null,"id"?: string,"league_id"?: string | null,"outcome"?: string | null,"room_id"?: string | null,"started_at"?: string,"version"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "live_matches_guest_id_fkey"
      columns: ["guest_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "live_matches_host_id_fkey"
      columns: ["host_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "live_matches_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "leagues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "live_matches_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "live_rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"live_rooms": {
                  Row: {
                    "about": NonNullable<Json>,"closed_at": string | null,"created_at": string,"fixture": Json | null,"format": string,"guest_id": string | null,"host_id": string,"id": string,"invited_id": string | null,"joined_at": string | null,"league_id": string | null,"minutes": number,"version": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "about"?: NonNullable<Json>,"closed_at"?: string | null,"created_at"?: string,"fixture"?: Json | null,"format"?: string,"guest_id"?: string | null,"host_id": string,"id"?: string,"invited_id"?: string | null,"joined_at"?: string | null,"league_id"?: string | null,"minutes": number,"version"?: string | null
                  }
                  Update: {
                    "about"?: NonNullable<Json>,"closed_at"?: string | null,"created_at"?: string,"fixture"?: Json | null,"format"?: string,"guest_id"?: string | null,"host_id"?: string,"id"?: string,"invited_id"?: string | null,"joined_at"?: string | null,"league_id"?: string | null,"minutes"?: number,"version"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "live_rooms_guest_id_fkey"
      columns: ["guest_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "live_rooms_host_id_fkey"
      columns: ["host_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "live_rooms_invited_id_fkey"
      columns: ["invited_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "live_rooms_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "leagues"
      referencedColumns: ["id"]
    }
                  ]
                },"match_events": {
                  Row: {
                    "assist_ownership_id": string | null,"assist_player_name": string | null,"detail": string | null,"event_type": Database["public"]['Enums']["match_event_type"],"id": number,"match_id": string,"minute": number,"ownership_id": string | null,"player_name": string | null,"seq": number,"side": Database["public"]['Enums']["match_side"] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "assist_ownership_id"?: string | null,"assist_player_name"?: string | null,"detail"?: string | null,"event_type": Database["public"]['Enums']["match_event_type"],"id"?: never,"match_id": string,"minute": number,"ownership_id"?: string | null,"player_name"?: string | null,"seq": number,"side"?: Database["public"]['Enums']["match_side"] | null
                  }
                  Update: {
                    "assist_ownership_id"?: string | null,"assist_player_name"?: string | null,"detail"?: string | null,"event_type"?: Database["public"]['Enums']["match_event_type"],"id"?: never,"match_id"?: string,"minute"?: number,"ownership_id"?: string | null,"player_name"?: string | null,"seq"?: number,"side"?: Database["public"]['Enums']["match_side"] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "match_events_assist_ownership_id_fkey"
      columns: ["assist_ownership_id"]
isOneToOne: false
      referencedRelation: "card_ownership"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "match_events_assist_ownership_id_fkey"
      columns: ["assist_ownership_id"]
isOneToOne: false
      referencedRelation: "my_collection"
      referencedColumns: ["ownership_id"]
    },{
      foreignKeyName: "match_events_match_id_fkey"
      columns: ["match_id"]
isOneToOne: false
      referencedRelation: "matches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "match_events_ownership_id_fkey"
      columns: ["ownership_id"]
isOneToOne: false
      referencedRelation: "card_ownership"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "match_events_ownership_id_fkey"
      columns: ["ownership_id"]
isOneToOne: false
      referencedRelation: "my_collection"
      referencedColumns: ["ownership_id"]
    }
                  ]
                },"matches": {
                  Row: {
                    "away_score": number,"completed_at": string | null,"created_at": string,"decisions": NonNullable<Json>,"difficulty": string,"engine_version": string,"home_score": number,"id": string,"idempotency_key": string | null,"league_id": string | null,"live_id": string | null,"opponent_name": string,"opponent_rating": number,"opponent_team_id": string | null,"opponent_user_id": string | null,"orders": NonNullable<Json>,"revealed_minute": number,"reward_coins": number,"rewarded": boolean,"seed": number,"stats": NonNullable<Json>,"status": Database["public"]['Enums']["match_status"],"tactic": Database["public"]['Enums']["match_tactic"],"team_id": string | null,"team_snapshot": NonNullable<Json>,"user_id": string,"xp_gained": number
                  }
                  ComputedFields: never
                  Insert: {
                    "away_score"?: number,"completed_at"?: string | null,"created_at"?: string,"decisions"?: NonNullable<Json>,"difficulty"?: string,"engine_version": string,"home_score"?: number,"id"?: string,"idempotency_key"?: string | null,"league_id"?: string | null,"live_id"?: string | null,"opponent_name": string,"opponent_rating": number,"opponent_team_id"?: string | null,"opponent_user_id"?: string | null,"orders"?: NonNullable<Json>,"revealed_minute"?: number,"reward_coins"?: number,"rewarded"?: boolean,"seed": number,"stats"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["match_status"],"tactic": Database["public"]['Enums']["match_tactic"],"team_id"?: string | null,"team_snapshot"?: NonNullable<Json>,"user_id": string,"xp_gained"?: number
                  }
                  Update: {
                    "away_score"?: number,"completed_at"?: string | null,"created_at"?: string,"decisions"?: NonNullable<Json>,"difficulty"?: string,"engine_version"?: string,"home_score"?: number,"id"?: string,"idempotency_key"?: string | null,"league_id"?: string | null,"live_id"?: string | null,"opponent_name"?: string,"opponent_rating"?: number,"opponent_team_id"?: string | null,"opponent_user_id"?: string | null,"orders"?: NonNullable<Json>,"revealed_minute"?: number,"reward_coins"?: number,"rewarded"?: boolean,"seed"?: number,"stats"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["match_status"],"tactic"?: Database["public"]['Enums']["match_tactic"],"team_id"?: string | null,"team_snapshot"?: NonNullable<Json>,"user_id"?: string,"xp_gained"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "matches_league_id_fkey"
      columns: ["league_id"]
isOneToOne: false
      referencedRelation: "leagues"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_opponent_team_id_fkey"
      columns: ["opponent_team_id"]
isOneToOne: false
      referencedRelation: "teams"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_opponent_user_id_fkey"
      columns: ["opponent_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_team_id_fkey"
      columns: ["team_id"]
isOneToOne: false
      referencedRelation: "teams"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "matches_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"pack_openings": {
                  Row: {
                    "coin_transaction_id": number,"created_at": string,"id": string,"pack_id": string,"price_paid": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "coin_transaction_id": number,"created_at"?: string,"id"?: string,"pack_id": string,"price_paid": number,"user_id": string
                  }
                  Update: {
                    "coin_transaction_id"?: number,"created_at"?: string,"id"?: string,"pack_id"?: string,"price_paid"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pack_openings_coin_transaction_id_fkey"
      columns: ["coin_transaction_id"]
isOneToOne: true
      referencedRelation: "coin_transactions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pack_openings_pack_id_fkey"
      columns: ["pack_id"]
isOneToOne: false
      referencedRelation: "card_packs"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pack_openings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"play_times": {
                  Row: {
                    "code": string | null,"day_max": number | null,"ends_at": string | null,"extended": boolean,"locked_until": string | null,"minutes": number | null,"rescue": string | null,"seen_at": string,"used": number,"user_id": string,"wrong": number,"zone": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code"?: string | null,"day_max"?: number | null,"ends_at"?: string | null,"extended"?: boolean,"locked_until"?: string | null,"minutes"?: number | null,"rescue"?: string | null,"seen_at"?: string,"used"?: number,"user_id": string,"wrong"?: number,"zone"?: string | null
                  }
                  Update: {
                    "code"?: string | null,"day_max"?: number | null,"ends_at"?: string | null,"extended"?: boolean,"locked_until"?: string | null,"minutes"?: number | null,"rescue"?: string | null,"seen_at"?: string,"used"?: number,"user_id"?: string,"wrong"?: number,"zone"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "play_times_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"player_cards": {
                  Row: {
                    "created_at": string,"defending": number,"dribbling": number,"edition": string,"id": string,"is_purchasable": boolean,"market_price": number,"overall": number,"pace": number,"passing": number,"physicality": number,"player_id": string,"position": Database["public"]['Enums']["player_position"],"preferred_foot": Database["public"]['Enums']["preferred_foot"],"rarity": Database["public"]['Enums']["card_rarity"],"shooting": number,"skill_moves": number,"weak_foot": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"defending": number,"dribbling": number,"edition"?: string,"id"?: string,"is_purchasable"?: boolean,"market_price": number,"overall": number,"pace": number,"passing": number,"physicality": number,"player_id": string,"position": Database["public"]['Enums']["player_position"],"preferred_foot": Database["public"]['Enums']["preferred_foot"],"rarity": Database["public"]['Enums']["card_rarity"],"shooting": number,"skill_moves": number,"weak_foot": number
                  }
                  Update: {
                    "created_at"?: string,"defending"?: number,"dribbling"?: number,"edition"?: string,"id"?: string,"is_purchasable"?: boolean,"market_price"?: number,"overall"?: number,"pace"?: number,"passing"?: number,"physicality"?: number,"player_id"?: string,"position"?: Database["public"]['Enums']["player_position"],"preferred_foot"?: Database["public"]['Enums']["preferred_foot"],"rarity"?: Database["public"]['Enums']["card_rarity"],"shooting"?: number,"skill_moves"?: number,"weak_foot"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "player_cards_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    }
                  ]
                },"players": {
                  Row: {
                    "biography": string,"birth_date": string,"career_summary": NonNullable<Json>,"club": string,"created_at": string,"data_source": string,"first_name": string,"height_cm": number | null,"id": string,"image_path": string | null,"is_fictional": boolean,"known_as": string | null,"last_name": string,"license_ref": string | null,"nationality": string,"primary_position": Database["public"]['Enums']["player_position"]
                  }
                  ComputedFields: never
                  Insert: {
                    "biography"?: string,"birth_date": string,"career_summary"?: NonNullable<Json>,"club": string,"created_at"?: string,"data_source"?: string,"first_name": string,"height_cm"?: number | null,"id"?: string,"image_path"?: string | null,"is_fictional"?: boolean,"known_as"?: string | null,"last_name": string,"license_ref"?: string | null,"nationality": string,"primary_position": Database["public"]['Enums']["player_position"]
                  }
                  Update: {
                    "biography"?: string,"birth_date"?: string,"career_summary"?: NonNullable<Json>,"club"?: string,"created_at"?: string,"data_source"?: string,"first_name"?: string,"height_cm"?: number | null,"id"?: string,"image_path"?: string | null,"is_fictional"?: boolean,"known_as"?: string | null,"last_name"?: string,"license_ref"?: string | null,"nationality"?: string,"primary_position"?: Database["public"]['Enums']["player_position"]
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "avatar_key": string,"created_at": string,"display_name": string | null,"id": string,"level": number,"updated_at": string,"username": string,"xp": number
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_key"?: string,"created_at"?: string,"display_name"?: string | null,"id": string,"level"?: number,"updated_at"?: string,"username": string,"xp"?: number
                  }
                  Update: {
                    "avatar_key"?: string,"created_at"?: string,"display_name"?: string | null,"id"?: string,"level"?: number,"updated_at"?: string,"username"?: string,"xp"?: number
                  }
                  Relationships: [
                    
                  ]
                },"stadium_upgrade_costs": {
                  Row: {
                    "bonus_pct": number,"category": Database["public"]['Enums']["stadium_upgrade_category"],"cost": number,"description": string,"level": number
                  }
                  ComputedFields: never
                  Insert: {
                    "bonus_pct": number,"category": Database["public"]['Enums']["stadium_upgrade_category"],"cost": number,"description": string,"level": number
                  }
                  Update: {
                    "bonus_pct"?: number,"category"?: Database["public"]['Enums']["stadium_upgrade_category"],"cost"?: number,"description"?: string,"level"?: number
                  }
                  Relationships: [
                    
                  ]
                },"stadium_upgrades": {
                  Row: {
                    "category": Database["public"]['Enums']["stadium_upgrade_category"],"coin_transaction_id": number,"cost": number,"created_at": string,"from_level": number,"id": number,"stadium_id": string,"to_level": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category": Database["public"]['Enums']["stadium_upgrade_category"],"coin_transaction_id": number,"cost": number,"created_at"?: string,"from_level": number,"id"?: never,"stadium_id": string,"to_level": number,"user_id": string
                  }
                  Update: {
                    "category"?: Database["public"]['Enums']["stadium_upgrade_category"],"coin_transaction_id"?: number,"cost"?: number,"created_at"?: string,"from_level"?: number,"id"?: never,"stadium_id"?: string,"to_level"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stadium_upgrades_coin_transaction_id_fkey"
      columns: ["coin_transaction_id"]
isOneToOne: true
      referencedRelation: "coin_transactions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stadium_upgrades_stadium_id_fkey"
      columns: ["stadium_id"]
isOneToOne: false
      referencedRelation: "stadiums"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stadium_upgrades_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"stadiums": {
                  Row: {
                    "area": string | null,"capacity": number | null,"created_at": string,"design_template": string,"facilities_level": number,"id": string,"lighting_level": number,"name": string,"pitch_level": number,"seating_level": number,"stadium_level": number | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area"?: string | null,"capacity"?: never,"created_at"?: string,"design_template"?: string,"facilities_level"?: number,"id"?: string,"lighting_level"?: number,"name": string,"pitch_level"?: number,"seating_level"?: number,"stadium_level"?: never,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "area"?: string | null,"capacity"?: never,"created_at"?: string,"design_template"?: string,"facilities_level"?: number,"id"?: string,"lighting_level"?: number,"name"?: string,"pitch_level"?: number,"seating_level"?: number,"stadium_level"?: never,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stadiums_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"team_players": {
                  Row: {
                    "ownership_id": string,"slot": number,"team_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ownership_id": string,"slot": number,"team_id": string,"user_id"?: string
                  }
                  Update: {
                    "ownership_id"?: string,"slot"?: number,"team_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "team_players_ownership_id_user_id_fkey"
      columns: ["ownership_id","user_id"]
isOneToOne: false
      referencedRelation: "card_ownership"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "team_players_ownership_id_user_id_fkey"
      columns: ["ownership_id","user_id"]
isOneToOne: false
      referencedRelation: "my_collection"
      referencedColumns: ["ownership_id","user_id"]
    },{
      foreignKeyName: "team_players_team_id_user_id_fkey"
      columns: ["team_id","user_id"]
isOneToOne: false
      referencedRelation: "teams"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"teams": {
                  Row: {
                    "captain_ownership_id": string | null,"chemistry_cached": number,"created_at": string,"formation": Database["public"]['Enums']["formation_code"],"id": string,"is_active": boolean,"logo_template": string,"name": string,"overall_cached": number,"primary_color": string,"secondary_color": string,"tactic": Database["public"]['Enums']["match_tactic"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "captain_ownership_id"?: string | null,"chemistry_cached"?: number,"created_at"?: string,"formation"?: Database["public"]['Enums']["formation_code"],"id"?: string,"is_active"?: boolean,"logo_template"?: string,"name": string,"overall_cached"?: number,"primary_color"?: string,"secondary_color"?: string,"tactic"?: Database["public"]['Enums']["match_tactic"],"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "captain_ownership_id"?: string | null,"chemistry_cached"?: number,"created_at"?: string,"formation"?: Database["public"]['Enums']["formation_code"],"id"?: string,"is_active"?: boolean,"logo_template"?: string,"name"?: string,"overall_cached"?: number,"primary_color"?: string,"secondary_color"?: string,"tactic"?: Database["public"]['Enums']["match_tactic"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "teams_captain_owned_fk"
      columns: ["captain_ownership_id","user_id"]
isOneToOne: false
      referencedRelation: "card_ownership"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "teams_captain_owned_fk"
      columns: ["captain_ownership_id","user_id"]
isOneToOne: false
      referencedRelation: "my_collection"
      referencedColumns: ["ownership_id","user_id"]
    },{
      foreignKeyName: "teams_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"user_achievements": {
                  Row: {
                    "achievement_id": string,"claimed_at": string | null,"unlocked_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "achievement_id": string,"claimed_at"?: string | null,"unlocked_at"?: string,"user_id": string
                  }
                  Update: {
                    "achievement_id"?: string,"claimed_at"?: string | null,"unlocked_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_achievements_achievement_id_fkey"
      columns: ["achievement_id"]
isOneToOne: false
      referencedRelation: "achievements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_achievements_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"user_challenges": {
                  Row: {
                    "challenge_id": string,"claimed_at": string | null,"completed_at": string | null,"period_start": string,"progress": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "challenge_id": string,"claimed_at"?: string | null,"completed_at"?: string | null,"period_start": string,"progress"?: number,"user_id": string
                  }
                  Update: {
                    "challenge_id"?: string,"claimed_at"?: string | null,"completed_at"?: string | null,"period_start"?: string,"progress"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_challenges_challenge_id_fkey"
      columns: ["challenge_id"]
isOneToOne: false
      referencedRelation: "challenges"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_challenges_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"wallets": {
                  Row: {
                    "balance": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "balance"?: number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "balance"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "wallets_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "card_catalog": {
                  Row: {
                    "biography": string,"birth_date": string,"card_id": string,"career_summary": NonNullable<Json>,"club": string,"defending": number,"display_name": string | null,"dribbling": number,"edition": string,"first_name": string,"height_cm": number | null,"image_path": string | null,"is_fictional": boolean,"is_purchasable": boolean,"known_as": string | null,"last_name": string,"market_price": number,"nationality": string,"overall": number,"pace": number,"passing": number,"physicality": number,"player_id": string,"position": Database["public"]['Enums']["player_position"],"preferred_foot": Database["public"]['Enums']["preferred_foot"],"rarity": Database["public"]['Enums']["card_rarity"],"search_name": string | null,"shooting": number,"skill_moves": number,"weak_foot": number
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "player_cards_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    }
                  ]
                },"my_collection": {
                  Row: {
                    "acquired_at": string,"acquired_via": Database["public"]['Enums']["acquisition_source"],"card_id": string,"club": string,"defending": number,"display_name": string | null,"dribbling": number,"first_name": string,"image_path": string | null,"is_starter": boolean | null,"known_as": string | null,"last_name": string,"market_price": number,"nationality": string,"overall": number,"ownership_id": string,"pace": number,"passing": number,"physicality": number,"player_id": string,"position": Database["public"]['Enums']["player_position"],"preferred_foot": Database["public"]['Enums']["preferred_foot"],"rarity": Database["public"]['Enums']["card_rarity"],"search_name": string | null,"shooting": number,"skill_moves": number,"upgrade_level": number,"user_id": string,"weak_foot": number
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "card_ownership_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "player_cards_player_id_fkey"
      columns: ["player_id"]
isOneToOne: false
      referencedRelation: "players"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "add_friend":
{ Args: { "p_code": string }; Returns: string
                           },
"allow_play_time":
{ Args: { "p_code": string,"p_minutes": number }; Returns: Json
                           },
"answer_friend":
{ Args: { "p_user": string,"p_yes": boolean }; Returns: undefined
                           },
"ask_friend":
{ Args: { "p_username": string }; Returns: string
                           },
"buy_card":
{ Args: { "p_card_id": string,"p_idempotency_key": string }; Returns: string
                           },
"career_styles":
{ Args: Record<PropertyKey, never>; Returns: {
              "defending": number,"dribbling": number,"pace": number,"passing": number,"physicality": number,"shooting": number,"style": string
            }[]
                           },
"choose_play_time":
{ Args: { "p_minutes"?: number,"p_zone"?: string }; Returns: Json
                           },
"claim_achievement":
{ Args: { "p_achievement_id": string }; Returns: Json
                           },
"claim_challenge":
{ Args: { "p_challenge_id": string }; Returns: Json
                           },
"close_live_room":
{ Args: { "p_room": string }; Returns: undefined
                           },
"create_career_player":
{ Args: { "p_foot": string,"p_look": Json,"p_name": string,"p_number": number,"p_position": string,"p_style": string }; Returns: undefined
                           },
"create_league":
{ Args: { "p_name": string,"p_rules": Json }; Returns: string
                           },
"create_team":
{ Args: { "p_copy_from"?: string,"p_logo_template"?: string,"p_name": string,"p_primary_color"?: string,"p_secondary_color"?: string }; Returns: string
                           },
"crew_invitation":
{ Args: { "p_crew": string }; Returns: {
              "difficulty": string,"format": string,"free": number,"host_username": string,"minutes": number
            }[]
                           },
"delete_league_message":
{ Args: { "p_id": number }; Returns: undefined
                           },
"delete_team":
{ Args: { "p_team_id": string }; Returns: undefined
                           },
"dismiss_invitation":
{ Args: { "p_id": string }; Returns: undefined
                           },
"extend_play_time":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"find_crew":
{ Args: { "p_code": string }; Returns: string
                           },
"finish_career_match":
{ Args: { "p_did": Json,"p_match": string,"p_payload": Json,"p_user_id": string }; Returns: string
                           },
"finish_crew_match":
{ Args: { "p_did": Json,"p_match": string,"p_payload": Json }; Returns: undefined
                           },
"finish_live_match":
{ Args: { "p_guest": Json,"p_host": Json,"p_match": string }; Returns: undefined
                           },
"finish_match":
{ Args: { "p_match": string,"p_payload": Json,"p_user_id": string }; Returns: string
                           },
"friend_invitation":
{ Args: { "p_code": string }; Returns: {
              "avatar_key": string,"display_name": string,"friends": boolean,"level": number,"mine": boolean,"username": string
            }[]
                           },
"friend_limits":
{ Args: Record<PropertyKey, never>; Returns: {
              "friends": number,"requests": number
            }[]
                           },
"friend_state":
{ Args: { "p_username": string }; Returns: string
                           },
"friend_suggestions":
{ Args: Record<PropertyKey, never>; Returns: {
              "avatar_key": string,"display_name": string,"league": string,"level": number,"user_id": string,"username": string
            }[]
                           },
"friendly_limits":
{ Args: Record<PropertyKey, never>; Returns: {
              "rewarded_per_opponent": number
            }[]
                           },
"get_achievements":
{ Args: Record<PropertyKey, never>; Returns: {
              "badge_icon": string,"claimed": boolean,"claimed_at": string,"code": string,"description": string,"id": string,"metric": string,"progress": number,"reward_coins": number,"reward_xp": number,"target": number,"title": string,"unlocked": boolean
            }[]
                           },
"get_area_table":
{ Args: { "p_period"?: string }; Returns: {
              "area": string,"goals": number,"is_mine": boolean,"managers": number,"wins": number
            }[]
                           },
"get_career":
{ Args: { "p_username": string }; Returns: Json
                           },
"get_challenges":
{ Args: Record<PropertyKey, never>; Returns: {
              "claimed": boolean,"code": string,"completed": boolean,"description": string,"id": string,"metric": string,"period": Database["public"]['Enums']["challenge_period"],"period_end": string,"period_start": string,"progress": number,"reward_coins": number,"reward_xp": number,"target": number,"title": string
            }[]
                           },
"get_friend_requests":
{ Args: Record<PropertyKey, never>; Returns: {
              "avatar_key": string,"created_at": string,"display_name": string,"incoming": boolean,"level": number,"user_id": string,"username": string
            }[]
                           },
"get_friendly_opponent":
{ Args: { "p_username": string }; Returns: Json
                           },
"get_friends":
{ Args: Record<PropertyKey, never>; Returns: {
              "avatar_key": string,"display_name": string,"level": number,"since": string,"user_id": string,"username": string
            }[]
                           },
"get_leaderboard":
{ Args: { "p_board": string,"p_limit"?: number,"p_period"?: string }; Returns: {
              "avatar_key": string,"display_name": string,"is_me": boolean,"level": number,"rank": number,"username": string,"value": number
            }[]
                           },
"get_manager_area":
{ Args: { "p_username": string }; Returns: string
                           },
"get_manager_profile":
{ Args: { "p_username": string }; Returns: Json
                           },
"invite_friend":
{ Args: { "p_crew"?: string,"p_league"?: string,"p_user": string }; Returns: undefined
                           },
"is_crew_member":
{ Args: { "p_crew": string }; Returns: boolean
                           },
"is_league_channel":
{ Args: { "p_topic": string }; Returns: boolean
                           },
"is_league_member":
{ Args: { "p_league": string }; Returns: boolean
                           },
"is_live_channel":
{ Args: { "p_topic": string }; Returns: boolean
                           },
"is_username_available":
{ Args: { "p_username": string }; Returns: boolean
                           },
"join_crew":
{ Args: { "p_crew": string }; Returns: undefined
                           },
"join_league":
{ Args: { "p_league": string }; Returns: string
                           },
"join_live_room":
{ Args: { "p_about"?: Json,"p_fixture": Json,"p_room": string,"p_user_id": string,"p_version": string }; Returns: undefined
                           },
"league_limits":
{ Args: Record<PropertyKey, never>; Returns: {
              "members": number,"owned_per_manager": number
            }[]
                           },
"league_results":
{ Args: { "p_league": string }; Returns: {
              "away_goals": number,"away_id": string,"home_goals": number,"home_id": string,"match_id": string,"played": boolean,"played_at": string
            }[]
                           },
"league_started":
{ Args: { "p_league": string }; Returns: boolean
                           },
"league_unread":
{ Args: Record<PropertyKey, never>; Returns: {
              "league_id": string,"unread": number
            }[]
                           },
"leave_crew":
{ Args: { "p_crew": string,"p_username"?: string }; Returns: undefined
                           },
"level_for_xp":
{ Args: { "p_xp": number }; Returns: number
                           },
"live_invitation":
{ Args: { "p_room": string }; Returns: {
              "format": string,"host_id": string,"host_username": string,"league_name": string,"minutes": number
            }[]
                           },
"match_limits":
{ Args: Record<PropertyKey, never>; Returns: {
              "cooldown_seconds": number,"goal_bonus": number,"goal_bonus_cap": number,"max_per_day": number,"rewarded_per_day": number
            }[]
                           },
"match_rewards":
{ Args: Record<PropertyKey, never>; Returns: {
              "coins": number,"difficulty": string,"result": string,"xp": number
            }[]
                           },
"may_play":
{ Args: { "p_users": (string)[] }; Returns: string
                           },
"my_friend_code":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"my_invitations":
{ Args: Record<PropertyKey, never>; Returns: {
              "created_at": string,"format": string,"host": string,"id": string,"kind": string,"league": string,"minutes": number,"target": string
            }[]
                           },
"my_news":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"open_crew":
{ Args: { "p_difficulty": string,"p_format": string,"p_minutes": number }; Returns: string
                           },
"open_live_room":
{ Args: { "p_format"?: string,"p_invited"?: string,"p_league"?: string,"p_minutes"?: number }; Returns: string
                           },
"open_pack":
{ Args: { "p_idempotency_key": string,"p_pack_id": string }; Returns: string
                           },
"play_time":
{ Args: { "p_seconds"?: number }; Returns: Json
                           },
"rarity_rank":
{ Args: { "p": Database["public"]['Enums']["card_rarity"] }; Returns: number
                           },
"read_league_chat":
{ Args: { "p_id": number,"p_league": string }; Returns: undefined
                           },
"record_match":
{ Args: { "p_idempotency_key": string,"p_payload": Json,"p_team_id": string,"p_user_id": string }; Returns: string
                           },
"record_match_decision":
{ Args: { "p_choice": string,"p_index": number,"p_match": string,"p_user_id": string }; Returns: undefined
                           },
"record_match_order":
{ Args: { "p_match": string,"p_minute": number,"p_order": Json,"p_user_id": string }; Returns: undefined
                           },
"remove_friend":
{ Args: { "p_user": string }; Returns: undefined
                           },
"remove_parent_code":
{ Args: { "p_code": string }; Returns: Json
                           },
"renew_friend_code":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"report_live_match":
{ Args: { "p_match": string,"p_saw": Json,"p_tape": string,"p_user_id": string }; Returns: boolean
                           },
"retire_career_player":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"reveal_match_minute":
{ Args: { "p_match": string,"p_minute": number,"p_user_id": string }; Returns: number
                           },
"save_lineup":
{ Args: { "p_captain": string,"p_formation": Database["public"]['Enums']["formation_code"],"p_slots": Json,"p_tactic": Database["public"]['Enums']["match_tactic"],"p_team_id": string }; Returns: undefined
                           },
"save_parent_code":
{ Args: { "p_minutes": number,"p_new"?: string,"p_old"?: string,"p_zone"?: string }; Returns: Json
                           },
"search_key":
{ Args: { "p_text": string }; Returns: string
                           },
"send_league_message":
{ Args: { "p_league": string,"p_text": string }; Returns: number
                           },
"set_active_team":
{ Args: { "p_team_id": string }; Returns: undefined
                           },
"set_league_rules":
{ Args: { "p_league": string,"p_rules": Json }; Returns: undefined
                           },
"start_career_match":
{ Args: { "p_idempotency_key": string,"p_payload": Json,"p_team_id": string,"p_user_id": string }; Returns: string
                           },
"start_crew_match":
{ Args: { "p_about": Json,"p_crew": string,"p_fixture": Json,"p_players": (string)[],"p_user_id": string,"p_version": string }; Returns: string
                           },
"start_live_match":
{ Args: { "p_room": string,"p_seed": number,"p_user_id": string,"p_version": string }; Returns: string
                           },
"start_match":
{ Args: { "p_idempotency_key": string,"p_payload": Json,"p_team_id": string,"p_user_id": string }; Returns: string
                           },
"train_career_player":
{ Args: { "p_to": Json }; Returns: undefined
                           },
"update_career_player":
{ Args: { "p_foot": string,"p_look": Json,"p_name": string,"p_number": number,"p_position": string }; Returns: undefined
                           },
"upgrade_stadium":
{ Args: { "p_category": Database["public"]['Enums']["stadium_upgrade_category"],"p_expected_level": number,"p_idempotency_key": string }; Returns: number
                           },
"void_live_match":
{ Args: { "p_match": string }; Returns: undefined
                           }
          }
          Enums: {
            "acquisition_source": "starter"|"pack"|"market"|"reward","card_rarity": "common"|"rare"|"epic"|"legendary"|"icon","challenge_period": "daily"|"weekly"|"team_building"|"milestone","coin_tx_type": "signup_bonus"|"match_reward"|"challenge_reward"|"achievement_reward"|"card_purchase"|"pack_purchase"|"stadium_upgrade"|"admin_adjustment","formation_code": "4-3-3"|"4-4-2"|"3-5-2"|"4-2-3-1","match_event_type": "kickoff"|"goal"|"own_goal"|"chance"|"save"|"yellow_card"|"red_card"|"substitution"|"injury"|"half_time"|"full_time","match_side": "home"|"away","match_status": "in_progress"|"completed"|"abandoned","match_tactic": "balanced"|"attacking"|"defensive","player_position": "GK"|"CB"|"LB"|"RB"|"CDM"|"CM"|"CAM"|"LM"|"RM"|"LW"|"RW"|"ST","preferred_foot": "left"|"right","stadium_upgrade_category": "seating"|"lighting"|"pitch"|"facilities"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "acquisition_source": ["starter", "pack", "market", "reward"],"card_rarity": ["common", "rare", "epic", "legendary", "icon"],"challenge_period": ["daily", "weekly", "team_building", "milestone"],"coin_tx_type": ["signup_bonus", "match_reward", "challenge_reward", "achievement_reward", "card_purchase", "pack_purchase", "stadium_upgrade", "admin_adjustment"],"formation_code": ["4-3-3", "4-4-2", "3-5-2", "4-2-3-1"],"match_event_type": ["kickoff", "goal", "own_goal", "chance", "save", "yellow_card", "red_card", "substitution", "injury", "half_time", "full_time"],"match_side": ["home", "away"],"match_status": ["in_progress", "completed", "abandoned"],"match_tactic": ["balanced", "attacking", "defensive"],"player_position": ["GK", "CB", "LB", "RB", "CDM", "CM", "CAM", "LM", "RM", "LW", "RW", "ST"],"preferred_foot": ["left", "right"],"stadium_upgrade_category": ["seating", "lighting", "pitch", "facilities"]
          }
        }
} as const
