package model

// LagSnapshotRequest reads offsets only; it never joins a group or commits offsets.
type LagSnapshotRequest struct {
	ConnectionRequest
	Groups []string `json:"groups"`
}
type GroupLagSample struct {
	GroupID    string `json:"groupId"`
	Lag        *int64 `json:"lag"`
	Partitions int    `json:"partitions"`
	Error      string `json:"error,omitempty"`
}
type LagSnapshotResponse struct {
	Timestamp string           `json:"timestamp"`
	Items     []GroupLagSample `json:"items"`
}
