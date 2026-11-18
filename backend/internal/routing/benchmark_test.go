package routing

import (
	"context"
	"fmt"
	"testing"
)

func benchmarkFixture(n int) ([]Stop, [][]int, []int) {
	stops := make([]Stop, n)
	matrix := make([][]int, n)
	order := make([]int, n)
	abs := func(x int) int {
		if x < 0 {
			return -x
		}
		return x
	}
	for i := 0; i < n; i++ {
		stops[i] = Stop{ID: fmt.Sprintf("stop-%d", i), Duration: 20}
		order[i] = i
		matrix[i] = make([]int, n)
		for j := 0; j < n; j++ {
			if i != j {
				matrix[i][j] = 1 + abs((i*7)%n-(j*7)%n) + abs((i*11)%n-(j*11)%n) + (i+2*j)%5
			}
		}
	}
	return stops, matrix, order
}

// Simple nearest-neighbor comparison baseline, starting with the first saved stop.
func greedyReference(matrix [][]int) []int {
	order := []int{0}
	used := make([]bool, len(matrix))
	used[0] = true
	for len(order) < len(matrix) {
		next, best := -1, 100000
		for j, cost := range matrix[order[len(order)-1]] {
			if !used[j] && cost >= 0 && cost < best {
				next, best = j, cost
			}
		}
		used[next] = true
		order = append(order, next)
	}
	return order
}
func TestControlledRouteQuality(t *testing.T) {
	for _, n := range []int{5, 10, 20} {
		stops, matrix, order := benchmarkFixture(n)
		original, _ := Evaluate(stops, matrix, order, 0, 1440)
		greedy, _ := Evaluate(stops, matrix, greedyReference(matrix), 0, 1440)
		proposed, err := Propose(context.Background(), stops, matrix, 0, 1440)
		if err != nil || len(proposed.Proposed.Conflicts) > 0 || len(proposed.Proposed.Visits) != n || proposed.Proposed.TravelMinutes > original.TravelMinutes || proposed.Proposed.TravelMinutes > greedy.TravelMinutes {
			t.Fatalf("%+v %v", proposed, err)
		}
		t.Logf("n=%d original=%d greedy=%d proposed=%d minutes", n, original.TravelMinutes, greedy.TravelMinutes, proposed.Proposed.TravelMinutes)
		if n == 5 {
			best := 100000
			var enumerate func(int)
			enumerate = func(k int) {
				if k == n {
					e, _ := Evaluate(stops, matrix, order, 0, 1440)
					if e.TravelMinutes < best {
						best = e.TravelMinutes
					}
					return
				}
				for j := k; j < n; j++ {
					order[k], order[j] = order[j], order[k]
					enumerate(k + 1)
					order[k], order[j] = order[j], order[k]
				}
			}
			enumerate(0)
			if proposed.Proposed.TravelMinutes < best {
				t.Fatal("cost below exhaustive optimum")
			}
			t.Logf("n=5 exhaustive=%d heuristic_gap=%d minutes", best, proposed.Proposed.TravelMinutes-best)
		}
	}
}
func BenchmarkPropose(b *testing.B) {
	for _, n := range []int{5, 10, 20} {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			stops, matrix, _ := benchmarkFixture(n)
			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				if _, err := Propose(context.Background(), stops, matrix, 0, 1440); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}
