# Frustrated User

Recover from invalid inputs, interrupted requests and slow search.

Four required fields rejected empty input. Interrupted preview displayed “Failed to fetch”. Retrying succeeded. A delayed search showed a loading message before results arrived.

13/13 steps passed (100.0%). 0 failed, 0 blocked, 0 unsupported steps attempted. 40 counted interactions; 16.27 s cumulative step time.

| Task | Outcome | Elapsed ms |
| --- | --- | ---: |
| Open protected dashboard and sign in | passed | 688 |
| Submit an empty trip form and recover | passed | 633 |
| Create dated trip | passed | 1216 |
| Navigate to Discover | passed | 1117 |
| Interrupt place search then retry | passed | 1820 |
| Search and save available destinations | passed | 1920 |
| Schedule two visits | passed | 1292 |
| Reload and recover both activities | passed | 632 |
| Select fixture map marker | passed | 535 |
| Recover from an interrupted route preview | passed | 1215 |
| Generate comparable schedule | passed | 1104 |
| Approve preview | passed | 1054 |
| Search on a delayed connection and observe loading | passed | 3048 |

[Browser observations](../benchmarks/frustrated-user.json) · [Final viewport](../screenshots/frustrated-user.png)
