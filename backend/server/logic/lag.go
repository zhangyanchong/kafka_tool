package logic

import (
	"context"
	"fmt"
	"github.com/twmb/franz-go/pkg/kadm"
	"github.com/twmb/franz-go/pkg/kgo"
	"kafka-tool/backend/server/model"
	"time"
)

// ReadGroupLag shares topic boundary requests across all selected groups.
// It only describes groups and reads committed/start/end offsets, never records.
func ReadGroupLag(ctx context.Context, client *kgo.Client, groups []string) (model.LagSnapshotResponse, error) {
	admin := kadm.NewClient(client)
	described, err := admin.DescribeGroups(ctx, groups...)
	if err != nil {
		return model.LagSnapshotResponse{}, fmt.Errorf("读取消费组信息失败：%s", FriendlyKafkaError(err))
	}
	fetched := admin.FetchManyOffsets(ctx, groups...)
	partitions := make(kadm.TopicsSet)
	for _, group := range groups {
		if item, ok := fetched[group]; ok && item.Err == nil {
			partitions.Merge(item.CommittedPartitions())
		}
		if item, ok := described[group]; ok && item.Err == nil {
			partitions.Merge(item.AssignedPartitions())
		}
	}
	topics := partitionSetTopics(partitions)
	var starts, ends kadm.ListedOffsets
	if len(topics) > 0 {
		starts, err = admin.ListStartOffsets(ctx, topics...)
		if err != nil {
			return model.LagSnapshotResponse{}, fmt.Errorf("读取起始位点失败：%s", FriendlyKafkaError(err))
		}
		ends, err = admin.ListEndOffsets(ctx, topics...)
		if err != nil {
			return model.LagSnapshotResponse{}, fmt.Errorf("读取结束位点失败：%s", FriendlyKafkaError(err))
		}
	}
	response := model.LagSnapshotResponse{Timestamp: time.Now().UTC().Format(time.RFC3339Nano), Items: make([]model.GroupLagSample, 0, len(groups))}
	for _, group := range groups {
		sample := model.GroupLagSample{GroupID: group}
		description, exists := described[group]
		offsets, fetchedOK := fetched[group]
		switch {
		case !exists || description.Err != nil:
			sample.Error = "消费组不存在或无权读取"
		case !fetchedOK || offsets.Err != nil:
			sample.Error = "消费组提交位点读取失败"
		default:
			sample = sumGroupLag(group, offsets.Fetched, description.AssignedPartitions(), starts, ends)
		}
		response.Items = append(response.Items, sample)
	}
	return response, nil
}
func sumGroupLag(group string, committed kadm.OffsetResponses, assigned kadm.TopicsSet, starts, ends kadm.ListedOffsets) model.GroupLagSample {
	sample := model.GroupLagSample{GroupID: group}
	set := mergeConsumerPartitionSet(committed, assigned)
	var total int64
	set.Each(func(topic string, partition int32) {
		sample.Partitions++
		start, startOK := starts.Lookup(topic, partition)
		end, endOK := ends.Lookup(topic, partition)
		commit, commitOK := committed.Lookup(topic, partition)
		if !startOK || !endOK || start.Err != nil || end.Err != nil || start.Offset < 0 || end.Offset < start.Offset {
			sample.Error = "部分分区位点不可用，无法确认总积压"
			return
		}
		if !commitOK || commit.Err != nil || commit.At < 0 {
			sample.Error = "部分分区尚无有效提交位点，无法确认总积压"
			return
		}
		if commit.At > end.Offset {
			sample.Error = "提交位点超过日志末尾，请检查位点重置或日志截断"
			return
		}
		// Data older than the retained log start is no longer consumable backlog.
		current := commit.At
		if current < start.Offset {
			current = start.Offset
		}
		total += end.Offset - current
	})
	if sample.Partitions == 0 {
		sample.Error = "暂无可用于计算积压的分区位点"
	}
	if sample.Error == "" {
		sample.Lag = &total
	}
	return sample
}
