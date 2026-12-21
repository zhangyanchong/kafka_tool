package logic

import (
	"errors"
	"github.com/twmb/franz-go/pkg/kadm"
	"testing"
)

func TestSumGroupLagRetainedPartitionsAndEmptyGroup(t *testing.T) {
	commits := kadm.OffsetResponses{"orders": {0: {Offset: kadm.Offset{At: 15}}, 1: {Offset: kadm.Offset{At: 5}}}}
	starts := kadm.ListedOffsets{"orders": {0: {Offset: 10}, 1: {Offset: 10}}}
	ends := kadm.ListedOffsets{"orders": {0: {Offset: 30}, 1: {Offset: 20}}}
	sample := sumGroupLag("orders-consumer", commits, nil, starts, ends)
	if sample.Error != "" || sample.Lag == nil || *sample.Lag != 25 || sample.Partitions != 2 {
		t.Fatalf("unexpected lag: %+v", sample)
	}
	empty := sumGroupLag("empty", nil, nil, nil, nil)
	if empty.Lag != nil || empty.Error == "" {
		t.Fatalf("empty group must be unknown, got %+v", empty)
	}
}
func TestSumGroupLagRejectsIncompleteOrInvalidPartitions(t *testing.T) {
	for _, name := range []string{"missing commit", "commit error", "missing boundary", "after end"} {
		t.Run(name, func(t *testing.T) {
			commits := kadm.OffsetResponses{"orders": {0: {Offset: kadm.Offset{At: 15}}, 1: {Offset: kadm.Offset{At: 15}}}}
			assigned := make(kadm.TopicsSet)
			assigned.Add("orders", 0, 1)
			starts := kadm.ListedOffsets{"orders": {0: {Offset: 10}, 1: {Offset: 10}}}
			ends := kadm.ListedOffsets{"orders": {0: {Offset: 30}, 1: {Offset: 20}}}
			switch name {
			case "missing commit":
				delete(commits["orders"], 1)
			case "commit error":
				commits["orders"][1] = kadm.OffsetResponse{Err: errors.New("denied")}
			case "missing boundary":
				delete(ends["orders"], 1)
			case "after end":
				commits["orders"][1] = kadm.OffsetResponse{Offset: kadm.Offset{At: 100}}
			}
			sample := sumGroupLag("group", commits, assigned, starts, ends)
			if sample.Lag != nil || sample.Error == "" {
				t.Fatalf("must not return partial/false-zero lag: %+v", sample)
			}
		})
	}
}
func TestSumGroupLagIncludesMultipleTopics(t *testing.T) {
	commits := kadm.OffsetResponses{"a": {0: {Offset: kadm.Offset{At: 10}}}, "b": {0: {Offset: kadm.Offset{At: 20}}}}
	starts := kadm.ListedOffsets{"a": {0: {Offset: 0}}, "b": {0: {Offset: 0}}}
	ends := kadm.ListedOffsets{"a": {0: {Offset: 15}}, "b": {0: {Offset: 30}}}
	sample := sumGroupLag("g", commits, nil, starts, ends)
	if sample.Lag == nil || *sample.Lag != 15 {
		t.Fatalf("unexpected aggregate: %+v", sample)
	}
}
