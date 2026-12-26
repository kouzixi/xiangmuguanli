export interface Stage {
  id: string;
  name: string;
  color: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Person {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Project {
  id: string;
  code: string | null;
  name: string;
  owner_unit: string | null;
  client: string | null;
  stage_id: string | null;
  owner_id: string | null;
  deal_status: 'negotiating' | 'won' | 'lost' | 'paused';
  progress: number;
  note: string | null;
  parent_id: string | null;
  pinned_at: string | null;
  color: string | null;
  address: string | null;
  lng: number | null;
  lat: number | null;
  geometry: string | null;
  extra: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ProjectView extends Project {
  stage_name?: string | null;
  stage_color?: string | null;
  owner_name?: string | null;
  parent_name?: string | null;
  child_count?: number;
  open_todos?: number;
  total_todos?: number;
  member_count?: number;
}

export interface ProjectMemberView {
  id: string;
  project_id: string;
  person_id: string;
  role: string | null;
  name: string;
  phone: string | null;
  email: string | null;
}

export interface Todo {
  id: string;
  project_id: string | null;
  title: string;
  note: string | null;
  done: number;
  done_at: string | null;
  due_date: string | null;
  assignee_id: string | null;
  important: number;
  start_date: string | null;
  progress: number | null;
  stage_id: string | null;
  /** 挂在某个文件引用上的待办（文件待办） */
  file_ref_id: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface TodoView extends Todo {
  project_name?: string | null;
  project_color?: string | null;
  assignee_name?: string | null;
  stage_name?: string | null;
  file_name?: string | null;
  file_path?: string | null;
}

export interface Topic {
  id: string;
  project_id: string;
  parent_id: string | null;
  name: string;
  shared: number;
  sort_order: number;
  /** 1 = 该主题下的文件按顺序显示编号（一键编号） */
  numbered: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface FileRef {
  id: string;
  project_id: string;
  topic_id: string | null;
  path: string;
  name: string;
  is_dir: number;
  size: number;
  modified: number | null;
  fingerprint: string | null;
  /** 同步到服务器后在共享根目录下的相对路径（materials/...） */
  storage_path: string | null;
  /** 文件内容 SHA-256（完整性校验 / 去重 / 本机缓存） */
  sha256: string | null;
  /** 同一主题下的显示顺序（拖动 / 上移下移 / 一键编号） */
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface CanvasMeta {
  colors: Record<string, string>;
  notes: Record<string, string>;
  positions: Record<string, { x: number; y: number }>;
  /** 按类型收成列表的折叠状态：true = 收起；没有记录默认收起 */
  collapsed: Record<string, boolean>;
}

// ---------------- 文件全文索引 ----------------

export interface FileTextRecord {
  ref_id: string;
  project_id: string;
  content: string;
  status: 'ok' | 'empty' | 'unsupported' | 'error' | 'too_large';
  message: string | null;
  indexed_size: number | null;
  indexed_modified: number | null;
  created_at: string;
  updated_at: string;
}

export interface OutboxRow {
  tbl: string;
  row_id: string;
  extra: string | null;
  changed_at: string;
}

export interface StageStat {
  stage_id: string | null;
  name: string;
  color: string;
  count: number;
}

export interface QuickNote {
  id: string;
  content: string;
  color: string | null;
  pinned_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface VersionMember {
  id: string;
  group_id: string;
  project_id: string;
  path: string;
  name: string;
  size: number;
  modified: number | null;
  fingerprint: string | null;
  status: 'draft' | 'final' | 'archived';
  note: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface VersionGroup {
  id: string;
  project_id: string;
  name: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  members: VersionMember[];
}

export type SearchKind =
  | 'project'
  | 'topic'
  | 'ref'
  | 'todo'
  | 'person'
  | 'quickNote'
  | 'canvasNote'
  | 'contact'
  | 'library'
  | 'doc'
  | 'link';

export interface SearchHit {
  key: string;
  kind: SearchKind;
  title: string;
  subtitle?: string;
  projectId?: string | null;
  nodeKey?: string;
  todoId?: string;
  noteId?: string;
  contactId?: string;
  libraryId?: string;
  docId?: string;
  webLinkId?: string;
}

export interface SearchGroup {
  label: string;
  hits: SearchHit[];
}

// ---------------- 通讯录 ----------------

export interface Organization {
  id: string;
  name: string;
  note: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface OrganizationView extends Organization {
  contact_count: number;
}

export interface Contact {
  id: string;
  name: string;
  org_id: string | null;
  title: string | null;
  phone: string | null;
  tel: string | null;
  email: string | null;
  wechat: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ContactView extends Contact {
  org_name: string | null;
}

export interface ProjectContactView {
  id: string;
  project_id: string;
  contact_id: string;
  roles: string[];
  note: string | null;
  name: string;
  org_name: string | null;
  title: string | null;
  phone: string | null;
  email: string | null;
  wechat: string | null;
}

// ---------------- 资料库 ----------------

export interface LibraryItem {
  id: string;
  code: string | null;
  title: string;
  category: string;
  /** 二级类型：文本模板 / 图纸模板 / 航拍影像 / 现场照片… */
  sub_category: string | null;
  status: 'current' | 'abolished' | 'replaced';
  replaced_by: string | null;
  issuer: string | null;
  effective_date: string | null;
  region: string | null;
  tags: string;
  note: string | null;
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  fingerprint: string | null;
  /** 同步到服务器后在共享根目录下的相对路径（library/...） */
  storage_path: string | null;
  sha256: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface LibraryItemView extends LibraryItem {
  replaced_by_title?: string | null;
  replaced_by_code?: string | null;
  project_count?: number;
  tags_arr: string[];
}

export interface ProjectLibraryView {
  id: string; // project_library.id
  project_id: string;
  item_id: string;
  note: string | null;
  sort_order: number;
  item_note: string | null;
  code: string | null;
  title: string;
  category: string;
  sub_category: string | null;
  status: 'current' | 'abolished' | 'replaced';
  replaced_by: string | null;
  issuer: string | null;
  effective_date: string | null;
  region: string | null;
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  storage_path?: string | null;
  sha256?: string | null;
}

// ---------------- 地图 ----------------

export interface GeoJSONGeometry {
  type: 'LineString' | 'MultiLineString' | 'Polygon' | 'MultiPolygon' | 'Point';
  coordinates: unknown;
}

export interface MapMarker {
  id: string;
  lng: number;
  lat: number;
  title: string;
  color: string;
  subtitle?: string;
}

// ---------------- 项目自定义字段 ----------------

export interface ProjectFieldDef {
  id: string;
  name: string;
  kind: 'text' | 'number' | 'date' | 'select';
  options?: string[];
}

// ---------------- 知识库 ----------------

export interface KnowledgeDoc {
  id: string;
  parent_id: string | null;
  title: string;
  icon: string | null;
  content: string | null;
  content_text: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

// ---------------- 项目审查 ----------------

export interface Review {
  id: string;
  project_id: string;
  stage_id: string | null;
  level: string;
  status: 'pending' | 'passed' | 'conditional' | 'failed';
  review_date: string | null;
  location: string | null;
  opinion: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ReviewParticipantView {
  id: string;
  review_id: string;
  kind: 'contact' | 'person';
  target_id: string;
  name: string;
  org_name: string | null;
  title: string | null;
  roles: string[];
  note: string | null;
}

export interface ReviewView extends Review {
  stage_name?: string | null;
  participants: ReviewParticipantView[];
}

// ---------------- 交付记录 ----------------

export interface DeliveryItem {
  id: string;
  delivery_id: string;
  project_id: string;
  ref_id: string | null;
  source_path: string;
  name: string;
  sent_name: string;
  size: number | null;
  modified: number | null;
  fingerprint: string | null;
  version: string | null;
  sort_order: number;
  note: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Delivery {
  id: string;
  project_id: string;
  title: string;
  delivered_at: string | null;
  recipients: string[];
  method: string;
  target_path: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  items: DeliveryItem[];
}

// ---------------- 画布网址引用 ----------------

export interface WebLink {
  id: string;
  project_id: string;
  topic_id: string | null;
  url: string;
  title: string;
  note: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

// ---------------- 附近同事（局域网传输与共享） ----------------

export interface NearbyPeer {
  deviceId: string;
  name: string;
  ip: string;
  port: number;
  manual: boolean;
  online: boolean;
  lastSeen: number;
}

export interface NearbyTransfer {
  id: string;
  direction: 'send' | 'receive';
  peerName: string;
  peerId: string;
  name: string;
  fileCount: number;
  doneFiles: number;
  totalBytes: number;
  doneBytes: number;
  speed: number;
  status: 'transferring' | 'done' | 'failed' | 'canceled';
  error: string | null;
  savePath: string | null;
  startedAt: number;
}

export interface NearbyShareFile {
  index: number;
  name: string;
  size: number;
}

export interface NearbyShare {
  token: string;
  url: string;
  createdAt: string;
  files: NearbyShareFile[];
  totalBytes: number;
  downloads: number;
  lastDownload: string | null;
  ips: string[];
}

export interface NearbyNic {
  name: string;
  address: string;
  netmask: string;
  mac: string;
}

export interface NearbyState {
  device: {
    deviceId: string;
    name: string;
    ip: string;
    ips: string[];
    nics: NearbyNic[];
    port: number;
    udpPort: number;
    visible: boolean;
    enabled: boolean;
  };
  settings: {
    name: string;
    visible: boolean;
    enabled: boolean;
    receiveDir: string;
    concurrency: number;
    udpPort: number;
    httpPort: number;
    downloadUrl: string;
    manualPeers: Array<{ ip: string; port: number }>;
  };
  peers: NearbyPeer[];
  activeTransfers: NearbyTransfer[];
  share: NearbyShare | null;
}

export interface NearbyTransferHistory {
  id: string;
  direction: 'send' | 'receive';
  peer_name: string;
  peer_id: string | null;
  name: string;
  file_count: number;
  total_bytes: number;
  status: string;
  error: string | null;
  save_path: string | null;
  paths_json: string | null;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
}

export interface ProjectActivity {
  id: string;
  project_id: string;
  kind: string;
  title: string;
  detail: string | null;
  actor: string | null;
  ref_type: string | null;
  ref_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}
