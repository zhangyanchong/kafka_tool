// Package model contains the API request and response contracts.
package model

type ConnectionRequest struct {
	Name               string   `json:"name"`
	Brokers            []string `json:"brokers"`
	SecurityProtocol   string   `json:"securityProtocol"`
	SASLMechanism      string   `json:"saslMechanism"`
	Username           string   `json:"username"`
	Password           string   `json:"password"`
	TLSSkipVerify      bool     `json:"tlsSkipVerify"`
	ConnectionTimeoutS int      `json:"connectionTimeoutSeconds"`
	SSHEnabled         bool     `json:"sshEnabled"`
	SSHAddress         string   `json:"sshAddress"`
	SSHUsername        string   `json:"sshUsername"`
	SSHPassword        string   `json:"sshPassword"`
}

type APIResponse struct {
	Success     bool     `json:"success"`
	Message     string   `json:"message"`
	BrokerCount int      `json:"brokerCount,omitempty"`
	Brokers     []string `json:"brokers,omitempty"`
	DurationMS  int64    `json:"durationMs,omitempty"`
}

type MessageSearchRequest struct {
	ConnectionRequest
	FromTime       string                   `json:"fromTime"`
	ToTime         string                   `json:"toTime"`
	Keyword        string                   `json:"keyword"`
	Conditions     []MessageSearchCondition `json:"conditions"`
	MatchAny       bool                     `json:"matchAny"`
	Limit          int                      `json:"limit"`
	ScanLimit      int                      `json:"scanLimit"`
	CompactResults bool                     `json:"compactResults"`
}

type MessageSearchCondition struct {
	Field string `json:"field"`
	Value string `json:"value"`
}

type ProduceMessageRequest struct {
	ConnectionRequest
	Key       string `json:"key"`
	Value     string `json:"value"`
	Partition *int32 `json:"partition,omitempty"`
}

type CreateTopicRequest struct {
	ConnectionRequest
	Partitions        int32 `json:"partitions"`
	ReplicationFactor int16 `json:"replicationFactor"`
}

type CreateTopicResponse struct {
	Success           bool   `json:"success"`
	Message           string `json:"message"`
	Partitions        int32  `json:"partitions"`
	ReplicationFactor int16  `json:"replicationFactor"`
}

type ProducedMessageResponse struct {
	Partition int32  `json:"partition"`
	Offset    int64  `json:"offset"`
	Timestamp string `json:"timestamp"`
}

type MetricSnapshotRequest struct {
	ConnectionRequest
	Topic   string `json:"topic"`
	GroupID string `json:"groupId"`
}

type TopicItem struct {
	Name               string `json:"name"`
	Partitions         int    `json:"partitions"`
	ConsumerGroupCount *int   `json:"consumerGroupCount,omitempty"`
	Internal           bool   `json:"internal"`
	Healthy            bool   `json:"healthy"`
	ProblemPartitions  int    `json:"problemPartitions"`
}

type TopicListResponse struct {
	Items           []TopicItem `json:"items"`
	Total           int         `json:"total"`
	TotalPartitions int         `json:"totalPartitions"`
}

type TopicConsumerGroupPlanItem struct {
	GroupID string   `json:"groupId"`
	Topics  []string `json:"topics"`
}

type TopicDeletionPlanResponse struct {
	Topic          string                       `json:"topic"`
	GroupsToDelete []TopicConsumerGroupPlanItem `json:"groupsToDelete"`
	GroupsKept     []TopicConsumerGroupPlanItem `json:"groupsKept"`
}

type TopicDeletionResponse struct {
	Success              bool                         `json:"success"`
	Message              string                       `json:"message"`
	DeletedGroups        []string                     `json:"deletedGroups"`
	GroupsKept           []TopicConsumerGroupPlanItem `json:"groupsKept"`
	FailedGroupDeletions []string                     `json:"failedGroupDeletions,omitempty"`
}

type TopicRecreationResponse struct {
	Success              bool     `json:"success"`
	Message              string   `json:"message"`
	Partitions           int32    `json:"partitions"`
	ReplicationFactor    int16    `json:"replicationFactor"`
	DeletedGroups        []string `json:"deletedGroups"`
	FailedGroupDeletions []string `json:"failedGroupDeletions,omitempty"`
}

type TopicPartitionHealthItem struct {
	Partition       int32    `json:"partition"`
	Leader          int32    `json:"leader"`
	LeaderEpoch     int32    `json:"leaderEpoch"`
	Replicas        []int32  `json:"replicas"`
	ISR             []int32  `json:"isr"`
	OfflineReplicas []int32  `json:"offlineReplicas"`
	Healthy         bool     `json:"healthy"`
	Issues          []string `json:"issues"`
	ErrorMessage    string   `json:"errorMessage,omitempty"`
}

type TopicHealthResponse struct {
	Topic                     string                     `json:"topic"`
	Internal                  bool                       `json:"internal"`
	Partitions                int                        `json:"partitions"`
	HealthyPartitions         int                        `json:"healthyPartitions"`
	ProblemPartitions         int                        `json:"problemPartitions"`
	NoLeaderPartitions        int                        `json:"noLeaderPartitions"`
	UnderReplicatedPartitions int                        `json:"underReplicatedPartitions"`
	OfflineReplicaPartitions  int                        `json:"offlineReplicaPartitions"`
	Items                     []TopicPartitionHealthItem `json:"items"`
}

type MessageHeader struct {
	Key    string `json:"key"`
	Value  string `json:"value"`
	Binary bool   `json:"binary,omitempty"`
	Null   bool   `json:"null,omitempty"`
}

type MessageItem struct {
	Headers      []MessageHeader `json:"headers"`
	Partition    int32           `json:"partition"`
	Offset       int64           `json:"offset"`
	Timestamp    string          `json:"timestamp"`
	Key          string          `json:"key"`
	Value        string          `json:"value"`
	Size         int             `json:"size"`
	Preview      string          `json:"preview,omitempty"`
	ValueOmitted bool            `json:"valueOmitted,omitempty"`
}

type MessageReadRequest struct {
	ConnectionRequest
	Partition int32 `json:"partition"`
	Offset    int64 `json:"offset"`
}

type MessageSearchResponse struct {
	Topic             string        `json:"topic,omitempty"`
	Items             []MessageItem `json:"items"`
	Total             int           `json:"total"`
	Scanned           int           `json:"scanned"`
	Truncated         bool          `json:"truncated"`
	EstimatedMessages *int64        `json:"estimatedMessages,omitempty"`
}

type TopicMessageEstimateResponse struct {
	Topic             string `json:"topic"`
	EstimatedMessages *int64 `json:"estimatedMessages"`
}

type ConsumerItem struct {
	Topics       []string `json:"topics"`
	GroupID      string   `json:"groupId"`
	State        string   `json:"state"`
	ProtocolType string   `json:"protocolType"`
	GroupType    string   `json:"groupType"`
}

type ConsumerListResponse struct {
	Items []ConsumerItem `json:"items"`
	Total int            `json:"total"`
}

type PartitionItem struct {
	Topic           string `json:"topic"`
	Partition       int32  `json:"partition"`
	LogStartOffset  int64  `json:"logStartOffset"`
	CommittedOffset int64  `json:"committedOffset"`
	LogEndOffset    int64  `json:"logEndOffset"`
	Lag             int64  `json:"lag"`
	HasCommitted    bool   `json:"hasCommitted"`
	OffsetStatus    string `json:"offsetStatus"`
	ErrorMessage    string `json:"errorMessage,omitempty"`
}

type ConsumerMemberAssignmentItem struct {
	Topic      string  `json:"topic"`
	Partitions []int32 `json:"partitions"`
}

type ConsumerMemberItem struct {
	MemberID       string                         `json:"memberId"`
	InstanceID     string                         `json:"instanceId,omitempty"`
	ClientID       string                         `json:"clientId"`
	ClientHost     string                         `json:"clientHost"`
	PartitionCount int                            `json:"partitionCount"`
	Assignments    []ConsumerMemberAssignmentItem `json:"assignments"`
}

type ConsumerPartitionsResponse struct {
	GroupID          string               `json:"groupId"`
	State            string               `json:"state,omitempty"`
	ProtocolType     string               `json:"protocolType,omitempty"`
	Protocol         string               `json:"protocol,omitempty"`
	MembersAvailable bool                 `json:"membersAvailable"`
	Members          []ConsumerMemberItem `json:"members"`
	Items            []PartitionItem      `json:"items"`
	Total            int                  `json:"total"`
	TotalLag         int64                `json:"totalLag"`
}

type MetricSnapshotResponse struct {
	Timestamp       string `json:"timestamp"`
	Topic           string `json:"topic"`
	GroupID         string `json:"groupId,omitempty"`
	HasConsumer     bool   `json:"hasConsumer"`
	Partitions      int    `json:"partitions"`
	StartOffset     int64  `json:"startOffset"`
	EndOffset       int64  `json:"endOffset"`
	CommittedOffset int64  `json:"committedOffset"`
	Lag             int64  `json:"lag"`
}
