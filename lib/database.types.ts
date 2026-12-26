
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "blocks": {
                  Row: {
                    "blocked_id": string,"blocker_id": string,"created_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_id": string,"blocker_id"?: string,"created_at"?: string
                  }
                  Update: {
                    "blocked_id"?: string,"blocker_id"?: string,"created_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "blocks_blocked_id_fkey"
      columns: ["blocked_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blocks_blocker_id_fkey"
      columns: ["blocker_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"conversation_members": {
                  Row: {
                    "conversation_id": string,"joined_at": string,"last_read_at": string | null,"pending": boolean,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conversation_id": string,"joined_at"?: string,"last_read_at"?: string | null,"pending"?: boolean,"user_id": string
                  }
                  Update: {
                    "conversation_id"?: string,"joined_at"?: string,"last_read_at"?: string | null,"pending"?: boolean,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversation_members_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversation_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"conversations": {
                  Row: {
                    "created_at": string,"direct_key": string | null,"group_id": string | null,"id": string,"kind": Database["public"]['Enums']["conversation_kind"],"last_message_at": string | null,"started_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"direct_key"?: string | null,"group_id"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["conversation_kind"],"last_message_at"?: string | null,"started_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"direct_key"?: string | null,"group_id"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["conversation_kind"],"last_message_at"?: string | null,"started_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_group_id_fkey"
      columns: ["group_id"]
isOneToOne: true
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_started_by_fkey"
      columns: ["started_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"event_locations": {
                  Row: {
                    "category": Database["public"]['Enums']["spot_category"] | null,"event_id": string,"kind": Database["public"]['Enums']["spot_kind"],"lat": number,"line": string | null,"lng": number,"name": string,"notes": string | null,"spot_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: Database["public"]['Enums']["spot_category"] | null,"event_id": string,"kind": Database["public"]['Enums']["spot_kind"],"lat": number,"line"?: string | null,"lng": number,"name": string,"notes"?: string | null,"spot_id"?: string | null
                  }
                  Update: {
                    "category"?: Database["public"]['Enums']["spot_category"] | null,"event_id"?: string,"kind"?: Database["public"]['Enums']["spot_kind"],"lat"?: number,"line"?: string | null,"lng"?: number,"name"?: string,"notes"?: string | null,"spot_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_locations_event_id_fkey"
      columns: ["event_id"]
isOneToOne: true
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_locations_spot_id_fkey"
      columns: ["spot_id"]
isOneToOne: false
      referencedRelation: "spots"
      referencedColumns: ["id"]
    }
                  ]
                },"event_roads": {
                  Row: {
                    "event_id": string,"from_lat": number,"from_lng": number,"line": string | null,"miles": number | null,"name": string,"position": number,"road_id": string,"to_lat": number,"to_lng": number
                  }
                  ComputedFields: never
                  Insert: {
                    "event_id": string,"from_lat": number,"from_lng": number,"line"?: string | null,"miles"?: number | null,"name": string,"position": number,"road_id": string,"to_lat": number,"to_lng": number
                  }
                  Update: {
                    "event_id"?: string,"from_lat"?: number,"from_lng"?: number,"line"?: string | null,"miles"?: number | null,"name"?: string,"position"?: number,"road_id"?: string,"to_lat"?: number,"to_lng"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_roads_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"event_rsvps": {
                  Row: {
                    "event_id": string,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "event_id": string,"status": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "event_id"?: string,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_rsvps_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_rsvps_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"event_stops": {
                  Row: {
                    "after_road": number,"at": string | null,"category": Database["public"]['Enums']["spot_category"] | null,"event_id": string,"kind": Database["public"]['Enums']["spot_kind"] | null,"lat": number,"lng": number,"name": string,"note": string | null,"position": number,"purpose": string,"spot_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "after_road": number,"at"?: string | null,"category"?: Database["public"]['Enums']["spot_category"] | null,"event_id": string,"kind"?: Database["public"]['Enums']["spot_kind"] | null,"lat": number,"lng": number,"name": string,"note"?: string | null,"position": number,"purpose": string,"spot_id"?: string | null
                  }
                  Update: {
                    "after_road"?: number,"at"?: string | null,"category"?: Database["public"]['Enums']["spot_category"] | null,"event_id"?: string,"kind"?: Database["public"]['Enums']["spot_kind"] | null,"lat"?: number,"lng"?: number,"name"?: string,"note"?: string | null,"position"?: number,"purpose"?: string,"spot_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "event_stops_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "event_stops_spot_id_fkey"
      columns: ["spot_id"]
isOneToOne: false
      referencedRelation: "spots"
      referencedColumns: ["id"]
    }
                  ]
                },"events": {
                  Row: {
                    "announce_on_create": boolean,"created_at": string,"created_by": string | null,"description": string | null,"ends_at": string | null,"group_id": string,"id": string,"location_release_minutes": number | null,"remind_before_minutes": number | null,"remind_day_of": boolean,"sent_day_of_at": string | null,"sent_location_at": string | null,"sent_reminder_at": string | null,"sent_route_at": string | null,"starts_at": string,"status": Database["public"]['Enums']["event_status"],"timezone": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "announce_on_create"?: boolean,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"ends_at"?: string | null,"group_id": string,"id"?: string,"location_release_minutes"?: number | null,"remind_before_minutes"?: number | null,"remind_day_of"?: boolean,"sent_day_of_at"?: string | null,"sent_location_at"?: string | null,"sent_reminder_at"?: string | null,"sent_route_at"?: string | null,"starts_at": string,"status"?: Database["public"]['Enums']["event_status"],"timezone"?: string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "announce_on_create"?: boolean,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"ends_at"?: string | null,"group_id"?: string,"id"?: string,"location_release_minutes"?: number | null,"remind_before_minutes"?: number | null,"remind_day_of"?: boolean,"sent_day_of_at"?: string | null,"sent_location_at"?: string | null,"sent_reminder_at"?: string | null,"sent_route_at"?: string | null,"starts_at"?: string,"status"?: Database["public"]['Enums']["event_status"],"timezone"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "events_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    }
                  ]
                },"follows": {
                  Row: {
                    "created_at": string,"followee_id": string,"follower_id": string,"status": Database["public"]['Enums']["follow_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"followee_id": string,"follower_id"?: string,"status"?: Database["public"]['Enums']["follow_status"]
                  }
                  Update: {
                    "created_at"?: string,"followee_id"?: string,"follower_id"?: string,"status"?: Database["public"]['Enums']["follow_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "follows_followee_id_fkey"
      columns: ["followee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "follows_follower_id_fkey"
      columns: ["follower_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"group_invites": {
                  Row: {
                    "created_at": string,"created_by": string | null,"expires_at": string | null,"group_id": string,"id": string,"label": string | null,"max_uses": number | null,"revoked_at": string | null,"use_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"group_id": string,"id"?: string,"label"?: string | null,"max_uses"?: number | null,"revoked_at"?: string | null,"use_count"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"expires_at"?: string | null,"group_id"?: string,"id"?: string,"label"?: string | null,"max_uses"?: number | null,"revoked_at"?: string | null,"use_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_invites_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_invites_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    }
                  ]
                },"group_member_invites": {
                  Row: {
                    "created_at": string,"group_id": string,"invited_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"group_id": string,"invited_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"group_id"?: string,"invited_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_member_invites_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_member_invites_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_member_invites_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"group_members": {
                  Row: {
                    "group_id": string,"joined_at": string,"permissions": (string)[],"role": Database["public"]['Enums']["group_role"],"sees_from": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "group_id": string,"joined_at"?: string,"permissions"?: (string)[],"role"?: Database["public"]['Enums']["group_role"],"sees_from"?: string | null,"user_id": string
                  }
                  Update: {
                    "group_id"?: string,"joined_at"?: string,"permissions"?: (string)[],"role"?: Database["public"]['Enums']["group_role"],"sees_from"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "group_members_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "group_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"groups": {
                  Row: {
                    "avatar_crop": Json | null,"avatar_path": string | null,"avatar_source_path": string | null,"banner_crop": Json | null,"banner_path": string | null,"banner_source_path": string | null,"color": number,"created_at": string,"created_by": string | null,"description": string | null,"home_area": string | null,"id": string,"join_policy": Database["public"]['Enums']["group_join_policy"],"name": string,"short_id": string,"updated_at": string,"visibility": Database["public"]['Enums']["group_visibility"],"went_public_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_crop"?: Json | null,"avatar_path"?: string | null,"avatar_source_path"?: string | null,"banner_crop"?: Json | null,"banner_path"?: string | null,"banner_source_path"?: string | null,"color": number,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"home_area"?: string | null,"id"?: string,"join_policy"?: Database["public"]['Enums']["group_join_policy"],"name": string,"short_id": string,"updated_at"?: string,"visibility"?: Database["public"]['Enums']["group_visibility"],"went_public_at"?: string | null
                  }
                  Update: {
                    "avatar_crop"?: Json | null,"avatar_path"?: string | null,"avatar_source_path"?: string | null,"banner_crop"?: Json | null,"banner_path"?: string | null,"banner_source_path"?: string | null,"color"?: number,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"home_area"?: string | null,"id"?: string,"join_policy"?: Database["public"]['Enums']["group_join_policy"],"name"?: string,"short_id"?: string,"updated_at"?: string,"visibility"?: Database["public"]['Enums']["group_visibility"],"went_public_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "groups_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"heads_up_votes": {
                  Row: {
                    "heads_up_id": string,"still_there": boolean,"user_id": string,"voted_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "heads_up_id": string,"still_there": boolean,"user_id": string,"voted_at"?: string
                  }
                  Update: {
                    "heads_up_id"?: string,"still_there"?: boolean,"user_id"?: string,"voted_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "heads_up_votes_heads_up_id_fkey"
      columns: ["heads_up_id"]
isOneToOne: false
      referencedRelation: "heads_ups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "heads_up_votes_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"heads_ups": {
                  Row: {
                    "created_at": string,"created_by": string,"expires_at": string,"id": string,"kind": string,"lat": number,"lng": number,"note": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by": string,"expires_at": string,"id"?: string,"kind": string,"lat": number,"lng": number,"note"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"expires_at"?: string,"id"?: string,"kind"?: string,"lat"?: number,"lng"?: number,"note"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "heads_ups_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"join_requests": {
                  Row: {
                    "created_at": string,"group_id": string,"message": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"group_id": string,"message"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"group_id"?: string,"message"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "join_requests_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "join_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "body": string | null,"conversation_id": string,"created_at": string,"deleted_at": string | null,"edited_at": string | null,"event_id": string | null,"id": string,"media_kind": Database["public"]['Enums']["media_kind"] | null,"media_path": string | null,"sender_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"conversation_id": string,"created_at"?: string,"deleted_at"?: string | null,"edited_at"?: string | null,"event_id"?: string | null,"id"?: string,"media_kind"?: Database["public"]['Enums']["media_kind"] | null,"media_path"?: string | null,"sender_id"?: string | null
                  }
                  Update: {
                    "body"?: string | null,"conversation_id"?: string,"created_at"?: string,"deleted_at"?: string | null,"edited_at"?: string | null,"event_id"?: string | null,"id"?: string,"media_kind"?: Database["public"]['Enums']["media_kind"] | null,"media_path"?: string | null,"sender_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_sender_id_fkey"
      columns: ["sender_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "actor_id": string | null,"conversation_id": string | null,"created_at": string,"detail": NonNullable<Json>,"event_id": string | null,"group_id": string | null,"id": string,"kind": string,"pushed_at": string | null,"read_at": string | null,"road_id": string | null,"spot_id": string | null,"title": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"conversation_id"?: string | null,"created_at"?: string,"detail"?: NonNullable<Json>,"event_id"?: string | null,"group_id"?: string | null,"id"?: string,"kind": string,"pushed_at"?: string | null,"read_at"?: string | null,"road_id"?: string | null,"spot_id"?: string | null,"title"?: string | null,"user_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"conversation_id"?: string | null,"created_at"?: string,"detail"?: NonNullable<Json>,"event_id"?: string | null,"group_id"?: string | null,"id"?: string,"kind"?: string,"pushed_at"?: string | null,"read_at"?: string | null,"road_id"?: string | null,"spot_id"?: string | null,"title"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_spot_id_fkey"
      columns: ["spot_id"]
isOneToOne: false
      referencedRelation: "spots"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profile_media": {
                  Row: {
                    "caption": string | null,"created_at": string,"id": string,"kind": Database["public"]['Enums']["media_kind"],"path": string,"sort": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "caption"?: string | null,"created_at"?: string,"id"?: string,"kind": Database["public"]['Enums']["media_kind"],"path": string,"sort"?: number,"user_id"?: string
                  }
                  Update: {
                    "caption"?: string | null,"created_at"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["media_kind"],"path"?: string,"sort"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_media_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profile_spot_groups": {
                  Row: {
                    "group_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "group_id": string,"user_id"?: string
                  }
                  Update: {
                    "group_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profile_spot_groups_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profile_spot_groups_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_crop": Json | null,"avatar_path": string | null,"avatar_preset": string | null,"avatar_source_path": string | null,"banner_crop": Json | null,"banner_path": string | null,"banner_source_path": string | null,"bio": string | null,"created_at": string,"display_name": string,"dm_policy": Database["public"]['Enums']["dm_policy"],"id": string,"is_private": boolean,"spots_display": Database["public"]['Enums']["spots_display"],"terms_accepted_at": string,"updated_at": string,"username": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_crop"?: Json | null,"avatar_path"?: string | null,"avatar_preset"?: string | null,"avatar_source_path"?: string | null,"banner_crop"?: Json | null,"banner_path"?: string | null,"banner_source_path"?: string | null,"bio"?: string | null,"created_at"?: string,"display_name": string,"dm_policy"?: Database["public"]['Enums']["dm_policy"],"id": string,"is_private"?: boolean,"spots_display"?: Database["public"]['Enums']["spots_display"],"terms_accepted_at"?: string,"updated_at"?: string,"username": string
                  }
                  Update: {
                    "avatar_crop"?: Json | null,"avatar_path"?: string | null,"avatar_preset"?: string | null,"avatar_source_path"?: string | null,"banner_crop"?: Json | null,"banner_path"?: string | null,"banner_source_path"?: string | null,"bio"?: string | null,"created_at"?: string,"display_name"?: string,"dm_policy"?: Database["public"]['Enums']["dm_policy"],"id"?: string,"is_private"?: boolean,"spots_display"?: Database["public"]['Enums']["spots_display"],"terms_accepted_at"?: string,"updated_at"?: string,"username"?: string
                  }
                  Relationships: [
                    
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string,"created_at": string,"endpoint": string,"p256dh": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth": string,"created_at"?: string,"endpoint": string,"p256dh": string,"user_id": string
                  }
                  Update: {
                    "auth"?: string,"created_at"?: string,"endpoint"?: string,"p256dh"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "push_subscriptions_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"rep_events": {
                  Row: {
                    "decided_at": string,"kind": string,"outcome": string,"points": number,"road_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "decided_at"?: string,"kind": string,"outcome": string,"points": number,"road_id": string,"user_id": string
                  }
                  Update: {
                    "decided_at"?: string,"kind"?: string,"outcome"?: string,"points"?: number,"road_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rep_events_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"road_checks": {
                  Row: {
                    "decided_at": string | null,"flagged_at": string,"kind": string,"points": number | null,"road_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "decided_at"?: string | null,"flagged_at"?: string,"kind": string,"points"?: number | null,"road_id": string,"status"?: string
                  }
                  Update: {
                    "decided_at"?: string | null,"flagged_at"?: string,"kind"?: string,"points"?: number | null,"road_id"?: string,"status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"road_photos": {
                  Row: {
                    "caption": string | null,"created_at": string,"id": string,"path": string,"road_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "caption"?: string | null,"created_at"?: string,"id"?: string,"path": string,"road_id": string,"user_id"?: string
                  }
                  Update: {
                    "caption"?: string | null,"created_at"?: string,"id"?: string,"path"?: string,"road_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "road_photos_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"road_ratings": {
                  Row: {
                    "created_at": string,"drove_it": boolean,"flag_times": NonNullable<Json>,"flags": (string)[],"local_best": boolean,"note": string | null,"pavement": Database["public"]['Enums']["pavement_condition"] | null,"road_id": string,"traffic": Database["public"]['Enums']["traffic_level"] | null,"updated_at": string,"user_id": string,"vehicle": Database["public"]['Enums']["vehicle_kind"] | null,"worth": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"drove_it"?: boolean,"flag_times"?: NonNullable<Json>,"flags"?: (string)[],"local_best"?: boolean,"note"?: string | null,"pavement"?: Database["public"]['Enums']["pavement_condition"] | null,"road_id": string,"traffic"?: Database["public"]['Enums']["traffic_level"] | null,"updated_at"?: string,"user_id"?: string,"vehicle"?: Database["public"]['Enums']["vehicle_kind"] | null,"worth"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"drove_it"?: boolean,"flag_times"?: NonNullable<Json>,"flags"?: (string)[],"local_best"?: boolean,"note"?: string | null,"pavement"?: Database["public"]['Enums']["pavement_condition"] | null,"road_id"?: string,"traffic"?: Database["public"]['Enums']["traffic_level"] | null,"updated_at"?: string,"user_id"?: string,"vehicle"?: Database["public"]['Enums']["vehicle_kind"] | null,"worth"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "road_ratings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"road_scores": {
                  Row: {
                    "attempts": number,"details": Json | null,"note": string | null,"requested_at": string,"requested_by": string | null,"scored_at": string | null,"scores": Json | null,"spot_id": string,"started_at": string | null,"status": Database["public"]['Enums']["score_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"details"?: Json | null,"note"?: string | null,"requested_at"?: string,"requested_by"?: string | null,"scored_at"?: string | null,"scores"?: Json | null,"spot_id": string,"started_at"?: string | null,"status"?: Database["public"]['Enums']["score_status"]
                  }
                  Update: {
                    "attempts"?: number,"details"?: Json | null,"note"?: string | null,"requested_at"?: string,"requested_by"?: string | null,"scored_at"?: string | null,"scores"?: Json | null,"spot_id"?: string,"started_at"?: string | null,"status"?: Database["public"]['Enums']["score_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "road_scores_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "road_scores_spot_id_fkey"
      columns: ["spot_id"]
isOneToOne: true
      referencedRelation: "spots"
      referencedColumns: ["id"]
    }
                  ]
                },"speed_reports": {
                  Row: {
                    "posted_limit": number,"reported_at": string,"road_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "posted_limit": number,"reported_at"?: string,"road_id": string,"user_id"?: string
                  }
                  Update: {
                    "posted_limit"?: number,"reported_at"?: string,"road_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "speed_reports_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"spot_groups": {
                  Row: {
                    "added_by": string | null,"created_at": string,"group_id": string,"spot_id": string,"status": Database["public"]['Enums']["spot_group_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "added_by"?: string | null,"created_at"?: string,"group_id": string,"spot_id": string,"status": Database["public"]['Enums']["spot_group_status"]
                  }
                  Update: {
                    "added_by"?: string | null,"created_at"?: string,"group_id"?: string,"spot_id"?: string,"status"?: Database["public"]['Enums']["spot_group_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "spot_groups_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "spot_groups_group_id_fkey"
      columns: ["group_id"]
isOneToOne: false
      referencedRelation: "groups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "spot_groups_spot_id_fkey"
      columns: ["spot_id"]
isOneToOne: false
      referencedRelation: "spots"
      referencedColumns: ["id"]
    }
                  ]
                },"spots": {
                  Row: {
                    "category": Database["public"]['Enums']["spot_category"] | null,"created_at": string,"description": string | null,"end_frac": number | null,"id": string,"kind": Database["public"]['Enums']["spot_kind"],"lat": number,"line": string | null,"lng": number,"name": string,"owner_id": string,"public_note": string | null,"public_status": Database["public"]['Enums']["spot_public_status"],"reviewed_at": string | null,"road_id": string | null,"road_region": string | null,"show_on_profile": boolean,"start_frac": number | null,"submitted_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: Database["public"]['Enums']["spot_category"] | null,"created_at"?: string,"description"?: string | null,"end_frac"?: number | null,"id"?: string,"kind": Database["public"]['Enums']["spot_kind"],"lat": number,"line"?: string | null,"lng": number,"name": string,"owner_id"?: string,"public_note"?: string | null,"public_status"?: Database["public"]['Enums']["spot_public_status"],"reviewed_at"?: string | null,"road_id"?: string | null,"road_region"?: string | null,"show_on_profile"?: boolean,"start_frac"?: number | null,"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "category"?: Database["public"]['Enums']["spot_category"] | null,"created_at"?: string,"description"?: string | null,"end_frac"?: number | null,"id"?: string,"kind"?: Database["public"]['Enums']["spot_kind"],"lat"?: number,"line"?: string | null,"lng"?: number,"name"?: string,"owner_id"?: string,"public_note"?: string | null,"public_status"?: Database["public"]['Enums']["spot_public_status"],"reviewed_at"?: string | null,"road_id"?: string | null,"road_region"?: string | null,"show_on_profile"?: boolean,"start_frac"?: number | null,"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "spots_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"sunday_line_going": {
                  Row: {
                    "area": string,"created_at": string,"sunday": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area": string,"created_at"?: string,"sunday": string,"user_id"?: string
                  }
                  Update: {
                    "area"?: string,"created_at"?: string,"sunday"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sunday_line_going_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"sunday_line_reminders": {
                  Row: {
                    "created_at": string,"last_sunday": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"last_sunday"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"last_sunday"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sunday_line_reminders_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"truth_ratings": {
                  Row: {
                    "flow": number | null,"note": string | null,"overall": number | null,"pavement": number | null,"road_id": string,"speed": number | null,"twisty": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "flow"?: number | null,"note"?: string | null,"overall"?: number | null,"pavement"?: number | null,"road_id": string,"speed"?: number | null,"twisty"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "flow"?: number | null,"note"?: string | null,"overall"?: number | null,"pavement"?: number | null,"road_id"?: string,"speed"?: number | null,"twisty"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"vehicle_photos": {
                  Row: {
                    "created_at": string,"id": string,"path": string,"sort": number,"user_id": string,"vehicle_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"path": string,"sort"?: number,"user_id"?: string,"vehicle_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"path"?: string,"sort"?: number,"user_id"?: string,"vehicle_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "vehicle_photos_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "vehicle_photos_vehicle_id_fkey"
      columns: ["vehicle_id"]
isOneToOne: false
      referencedRelation: "vehicles"
      referencedColumns: ["id"]
    }
                  ]
                },"vehicles": {
                  Row: {
                    "created_at": string,"id": string,"kind": Database["public"]['Enums']["vehicle_kind"],"make": string | null,"model": string,"note": string | null,"sort": number,"user_id": string,"year": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["vehicle_kind"],"make"?: string | null,"model": string,"note"?: string | null,"sort"?: number,"user_id"?: string,"year"?: number | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["vehicle_kind"],"make"?: string | null,"model"?: string,"note"?: string | null,"sort"?: number,"user_id"?: string,"year"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "vehicles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "road_community": {
                  Row: {
                    "by_car": number | null,"by_motorcycle": number | null,"drove_count": number | null,"flag_closed": number | null,"flag_gravel": number | null,"flag_paved": number | null,"flag_police": number | null,"flag_private": number | null,"local_best": number | null,"pavement_loose_gravel": number | null,"pavement_patchy": number | null,"pavement_rough": number | null,"pavement_smooth": number | null,"ratings": number | null,"reported_limit": number | null,"reported_limit_count": number | null,"road_id": string | null,"traffic_busy": number | null,"traffic_empty": number | null,"traffic_light": number | null,"worth_count": number | null,"worth_detour": number | null,"worth_nearby": number | null,"worth_skip": number | null,"worth_trip": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "accept_group_spot":
{ Args: { "p_group": string,"p_spot": string }; Returns: undefined
                           },
"add_heads_up":
{ Args: { "p_kind": string,"p_lat": number,"p_lng": number,"p_note"?: string }; Returns: string
                           },
"add_spot_to_group":
{ Args: { "p_group": string,"p_spot": string }; Returns: Database["public"]['Enums']["spot_group_status"]
                           },
"admin_feedback":
{ Args: { "p_limit"?: number,"p_open"?: boolean }; Returns: Json
                           },
"admin_feedback_done":
{ Args: { "p_done": boolean,"p_id": string }; Returns: undefined
                           },
"admin_recent_heads_ups":
{ Args: { "p_limit"?: number }; Returns: {
              "created_at": string,"expires_at": string,"gone_count": number,"id": string,"kind": string,"lat": number,"lng": number,"note": string,"still_count": number
            }[]
                           },
"admin_stats":
{ Args: { "p_days"?: number,"p_from"?: string,"p_group"?: string,"p_to"?: string }; Returns: Json
                           },
"admin_visit_sources":
{ Args: { "p_from": string,"p_to": string }; Returns: Json
                           },
"am_site_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"answer_group_invite":
{ Args: { "p_accept": boolean,"p_group": string }; Returns: undefined
                           },
"chat_people":
{ Args: { "p_conversation": string }; Returns: {
              "avatar_path": string,"avatar_preset": string,"display_name": string,"id": string,"username": string
            }[]
                           },
"claim_push":
{ Args: { "p_id": string }; Returns: Json
                           },
"claim_score_jobs":
{ Args: { "p_limit"?: number }; Returns: {
              "lat": number,"line": string,"lng": number,"name": string,"spot_id": string
            }[]
                           },
"count_view":
{ Args: { "p_page": string,"p_road"?: string }; Returns: undefined
                           },
"count_visit":
{ Args: { "p_pages": (string)[],"p_road"?: string }; Returns: undefined
                           },
"create_group":
{ Args: { "p_description": string,"p_home_area": string,"p_join_policy": Database["public"]['Enums']["group_join_policy"],"p_name": string,"p_visibility": Database["public"]['Enums']["group_visibility"] }; Returns: string
                           },
"create_invite":
{ Args: { "p_expires_at": string,"p_group": string,"p_label": string,"p_max_uses": number }; Returns: string
                           },
"decide_join_request":
{ Args: { "p_approve": boolean,"p_group": string,"p_user": string }; Returns: undefined
                           },
"delete_my_account":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"drop_push_device":
{ Args: { "p_endpoint": string }; Returns: undefined
                           },
"fail_score_job":
{ Args: { "p_note": string,"p_spot": string }; Returns: undefined
                           },
"finish_score_job":
{ Args: { "p_details": Json,"p_scores": Json,"p_spot": string }; Returns: undefined
                           },
"follow_counts":
{ Args: { "person": string }; Returns: {
              "followers": number,"following": number
            }[]
                           },
"group_member_count":
{ Args: { "p_group": string }; Returns: number
                           },
"group_visitor_summary":
{ Args: { "p_group": string }; Returns: {
              "organizer_avatar_path": string,"organizer_avatar_preset": string,"organizer_display_name": string,"organizer_username": string,"upcoming_events": number
            }[]
                           },
"invite_preview":
{ Args: { "p_token": string }; Returns: {
              "group_name": string,"member_count": number,"short_id": string,"usable": boolean,"visibility": Database["public"]['Enums']["group_visibility"]
            }[]
                           },
"invite_to_group":
{ Args: { "p_group": string,"p_username": string }; Returns: undefined
                           },
"join_group":
{ Args: { "p_group": string }; Returns: undefined
                           },
"live_heads_ups":
{ Args: { "e": number,"n": number,"s": number,"w": number }; Returns: {
              "created_at": string,"expires_at": string,"id": string,"kind": string,"lat": number,"lng": number,"mine": boolean,"note": string,"still_count": number
            }[]
                           },
"mark_notifications_read":
{ Args: { "p_ids"?: (string)[] }; Returns: undefined
                           },
"mark_read":
{ Args: { "p_conversation": string }; Returns: undefined
                           },
"message_candidates":
{ Args: { "q"?: string }; Returns: {
              "avatar_path": string,"avatar_preset": string,"display_name": string,"has_chat": boolean,"id": string,"reach": string,"username": string
            }[]
                           },
"my_conversations":
{ Args: Record<PropertyKey, never>; Returns: {
              "can_send": boolean,"group_name": string,"group_short_id": string,"id": string,"kind": Database["public"]['Enums']["conversation_kind"],"last_body": string,"last_has_media": boolean,"last_message_at": string,"last_sender_id": string,"other_avatar_path": string,"other_avatar_preset": string,"other_display_name": string,"other_id": string,"other_username": string,"unread": number,"waiting": boolean
            }[]
                           },
"my_solo_groups":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"profile_spot_public_groups":
{ Args: { "p_user": string }; Returns: {
              "group_name": string,"short_id": string,"spot_id": string
            }[]
                           },
"profile_spots":
{ Args: { "p_user": string }; Returns: {
              "category": Database["public"]['Enums']["spot_category"] | null,
"created_at": string,
"description": string | null,
"end_frac": number | null,
"id": string,
"kind": Database["public"]['Enums']["spot_kind"],
"lat": number,
"line": string | null,
"lng": number,
"name": string,
"owner_id": string,
"public_note": string | null,
"public_status": Database["public"]['Enums']["spot_public_status"],
"reviewed_at": string | null,
"road_id": string | null,
"road_region": string | null,
"show_on_profile": boolean,
"start_frac": number | null,
"submitted_at": string | null,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "spots"
        isOneToOne: false
        isSetofReturn: true
      } },
"redeem_invite":
{ Args: { "p_token": string }; Returns: string
                           },
"remove_member":
{ Args: { "p_group": string,"p_user": string }; Returns: undefined
                           },
"remove_message":
{ Args: { "p_message": string }; Returns: {
              "body": string | null,
"conversation_id": string,
"created_at": string,
"deleted_at": string | null,
"edited_at": string | null,
"event_id": string | null,
"id": string,
"media_kind": Database["public"]['Enums']["media_kind"] | null,
"media_path": string | null,
"sender_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "messages"
        isOneToOne: true
        isSetofReturn: false
      } },
"remove_push_subscription":
{ Args: { "p_endpoint": string }; Returns: undefined
                           },
"remove_spot_from_group":
{ Args: { "p_group": string,"p_spot": string }; Returns: undefined
                           },
"rep_summary":
{ Args: { "p_user": string }; Returns: {
              "added": number,"confirmed": number,"dismissed": number,"drivers": number,"points": number,"trusted": boolean
            }[]
                           },
"request_road_score":
{ Args: { "p_spot": string }; Returns: Database["public"]['Enums']["score_status"]
                           },
"review_road_check":
{ Args: { "p_accept": boolean,"p_kind": string,"p_points"?: number,"p_road": string }; Returns: undefined
                           },
"review_spot":
{ Args: { "p_approve": boolean,"p_note": string,"p_spot": string }; Returns: undefined
                           },
"revoke_invite":
{ Args: { "p_invite": string }; Returns: undefined
                           },
"road_photos":
{ Args: { "p_limit"?: number,"p_road": string }; Returns: {
              "caption": string,"created_at": string,"display_name": string,"id": string,"mine": boolean,"path": string,"username": string
            }[]
                           },
"road_reviews":
{ Args: { "p_limit"?: number,"p_road": string }; Returns: {
              "display_name": string,"flags": (string)[],"local_best": boolean,"note": string,"pavement": Database["public"]['Enums']["pavement_condition"],"updated_at": string,"user_id": string,"username": string,"vehicle": Database["public"]['Enums']["vehicle_kind"],"worth": number
            }[]
                           },
"roads_driven":
{ Args: { "p_user": string }; Returns: {
              "driven_at": string,"road_id": string
            }[]
                           },
"save_push_subscription":
{ Args: { "p_auth": string,"p_endpoint": string,"p_p256dh": string }; Returns: undefined
                           },
"search_people":
{ Args: { "q": string }; Returns: {
              "avatar_path": string,"avatar_preset": string,"display_name": string,"follows_me": boolean,"id": string,"is_private": boolean,"my_follow": Database["public"]['Enums']["follow_status"],"reason": string,"username": string
            }[]
                           },
"send_feedback":
{ Args: { "p_body": string,"p_device"?: string,"p_kind": string,"p_page"?: string,"p_road"?: string }; Returns: undefined
                           },
"set_event_location":
{ Args: { "p_event": string,"p_spot": string }; Returns: undefined
                           },
"set_event_route":
{ Args: { "p_event": string,"p_roads": Json }; Returns: undefined
                           },
"set_event_stops":
{ Args: { "p_event": string,"p_stops": Json }; Returns: undefined
                           },
"set_member_role":
{ Args: { "p_group": string,"p_permissions": (string)[],"p_role": Database["public"]['Enums']["group_role"],"p_user": string }; Returns: undefined
                           },
"start_direct":
{ Args: { "p_user": string }; Returns: string
                           },
"submit_spot_public":
{ Args: { "p_spot": string }; Returns: Database["public"]['Enums']["spot_public_status"]
                           },
"suggest_people":
{ Args: Record<PropertyKey, never>; Returns: {
              "avatar_path": string,"avatar_preset": string,"display_name": string,"follows_me": boolean,"id": string,"is_private": boolean,"my_follow": Database["public"]['Enums']["follow_status"],"reason": string,"username": string
            }[]
                           },
"sunday_line_people":
{ Args: { "p_area": string,"p_sunday": string }; Returns: {
              "avatar_path": string,"avatar_preset": string,"display_name": string,"going": number,"me": boolean,"username": string
            }[]
                           },
"transfer_organizer":
{ Args: { "p_group": string,"p_user": string }; Returns: undefined
                           },
"trusted_checkers":
{ Args: { "p_ids": (string)[] }; Returns: string[]
                           },
"unread_count":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"unread_notifications":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"vote_heads_up":
{ Args: { "p_id": string,"p_still_there": boolean }; Returns: undefined
                           },
"withdraw_spot_public":
{ Args: { "p_spot": string }; Returns: undefined
                           }
          }
          Enums: {
            "conversation_kind": "direct"|"group","dm_policy": "everyone"|"following"|"nobody","event_status": "scheduled"|"cancelled","follow_status": "pending"|"accepted","group_join_policy": "open"|"request","group_role": "organizer"|"moderator"|"member","group_visibility": "public"|"private","media_kind": "image"|"gif","pavement_condition": "smooth"|"patchy"|"rough"|"loose_gravel","score_status": "queued"|"scoring"|"done"|"failed","spot_category": "meetup"|"scenic"|"food"|"gas"|"parking"|"track"|"other","spot_group_status": "proposed"|"accepted","spot_kind": "point"|"road","spot_public_status": "none"|"pending"|"approved"|"rejected","spots_display": "all"|"selected"|"groups"|"none","traffic_level": "empty"|"light"|"busy","vehicle_kind": "car"|"motorcycle"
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
            "conversation_kind": ["direct", "group"],"dm_policy": ["everyone", "following", "nobody"],"event_status": ["scheduled", "cancelled"],"follow_status": ["pending", "accepted"],"group_join_policy": ["open", "request"],"group_role": ["organizer", "moderator", "member"],"group_visibility": ["public", "private"],"media_kind": ["image", "gif"],"pavement_condition": ["smooth", "patchy", "rough", "loose_gravel"],"score_status": ["queued", "scoring", "done", "failed"],"spot_category": ["meetup", "scenic", "food", "gas", "parking", "track", "other"],"spot_group_status": ["proposed", "accepted"],"spot_kind": ["point", "road"],"spot_public_status": ["none", "pending", "approved", "rejected"],"spots_display": ["all", "selected", "groups", "none"],"traffic_level": ["empty", "light", "busy"],"vehicle_kind": ["car", "motorcycle"]
          }
        }
} as const
