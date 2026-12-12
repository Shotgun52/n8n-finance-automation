# Sanitized workflow diagrams

These diagrams show the five sanitized exports. Each box represents a retained node.
Branch labels identify the original output slots, starting at 1.
Detached nodes and branches appear where they were present in the source exports.
Each workflow is inactive and its nodes are disabled.

## Backup and notification

~~~mermaid
flowchart LR
    N1["Scheduled Backup"]
    N2["Manual Backup"]
    N3["Build Snapshot"]
    N4["Check Snapshot"]
    N5["Write Snapshot"]
    N6["Notify Backup"]
    N7["Read Source Rows"]
    N1 --> N7
    N2 --> N7
    N3 --> N4
    N4 --> N5
    N5 --> N6
    N7 --> N3
~~~

## Cash and manual entries

~~~mermaid
flowchart LR
    N1["Receive Chat Event"]
    N2["Normalize Entry"]
    N3["Store Entry"]
    N4["Table Setup Helper"]
    N5["Check Normalized Entry"]
    N6["Confirm Entry"]
    N7["Route Chat Event"]
    N8["Parse Callback"]
    N9["Look Up Entry"]
    N10["Prepare Entry Update"]
    N11["Write Entry Update"]
    N12["Update Entry State"]
    N13["Acknowledge Callback"]
    N14["Confirm Callback"]
    N15["Route Request"]
    N16["Read Report Rows"]
    N17["Prepare Report Inputs"]
    N18["Send Report"]
    N19["Request Report Processing"]
    N20["Request Entry Parsing"]
    N21["Scheduled Report"]
    N1 --> N7
    N2 --> N5
    N5 --> N3
    N3 --> N6
    N7 -->|output 1| N15
    N7 -->|output 2| N8
    N8 --> N9
    N9 --> N10
    N10 --> N11
    N11 --> N12
    N12 --> N13
    N13 --> N14
    N15 -->|output 1| N16
    N15 -->|output 2| N16
    N15 -->|output 3| N16
    N15 -->|output 4| N20
    N16 --> N17
    N17 --> N19
    N19 --> N18
    N20 --> N2
    N21 --> N16
~~~

## Statement synchronization

~~~mermaid
flowchart LR
    N1["Manual Sync"]
    N2["Read Source Context"]
    N3["Fetch Statement"]
    N4["Normalize Transactions"]
    N5["Check Existing Transaction"]
    N6["Request Category Classification"]
    N7["Process Category Result"]
    N8["Write Transaction"]
    N9["Scheduled Sync"]
    N10["Route Transaction"]
    N11["Table Setup Helper"]
    N12["Check Secondary Route"]
    N13["Write Secondary Transaction"]
    N14["Send Transaction Notification"]
    N1 --> N2
    N2 --> N3
    N3 --> N4
    N4 --> N5
    N5 --> N6
    N6 --> N7
    N7 --> N10
    N9 --> N2
    N10 -->|output 1| N8
    N10 -->|output 2| N12
    N12 --> N13
    N13 --> N14
~~~

## Bank API prototype

~~~mermaid
flowchart LR
    N1["Manual API Start"]
    N2["Prepare Request Token"]
    N3["Request API Resource"]
    N4["Apply Cryptographic Transform"]
    N5["Write API State"]
    N6["Submit API Request"]
    N7["Detached Followup Request"]
    N8["Transform Followup Response"]
    N1 --> N2
    N2 --> N3
    N3 --> N4
    N4 --> N5
    N5 --> N6
    N7 --> N8
~~~

## Authorization callback

~~~mermaid
flowchart LR
    N1["Receive Authorization Callback"]
    N2["Parse Callback Payload"]
    N3["Return Alternative Response"]
    N4["Check Callback Input"]
    N5["Look Up Authorization State"]
    N6["Check Authorization State"]
    N7["Update Authorization State"]
    N8["Check Next Step"]
    N9["Prepare Request Token"]
    N10["Submit Authorization Request"]
    N11["Process Authorization Response"]
    N12["Write Authorization State"]
    N13["Return Completion Response"]
    N14["Prepare State Check"]
    N15["Apply Cryptographic Transform"]
    N16["Prepare State Fields"]
    N1 --> N2
    N2 --> N4
    N4 -->|output 1| N5
    N4 -->|output 2| N3
    N5 --> N14
    N6 -->|output 1| N7
    N6 -->|output 2| N3
    N7 --> N8
    N8 -->|output 1| N9
    N8 -->|output 2| N3
    N9 --> N10
    N10 --> N11
    N11 --> N15
    N12 --> N13
    N14 --> N6
    N15 --> N16
    N16 --> N12
~~~
