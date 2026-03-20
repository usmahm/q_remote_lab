
# Prototype Aim and Overview

The aim of this prototype is to demonstrate the feasibility of the remote laboratory system.  
The **Quanser QUBE-Servo 3** will be used to conduct a basic **square-wave angle tracking experiment**.

The objective is to implement an **end-to-end working system** that demonstrates the core concept:
a user can control real hardware remotely through a web browser and observe both visual and quantitative results in real time.

---

## 1.1 Prototype Operational Flow

The operational flow of the prototype is described as follows:

1. The user inputs a desired **angle reference** through a web interface.
2. The angle reference is transmitted to the **lab computer server**, which forwards the command to a **Raspberry Pi connected to the QUBE‑Servo 3**.
3. The **Raspberry Pi executes a control script** that drives the hardware to perform the square‑wave angle tracking task.
4. **Live video of the hardware**, along with **real‑time plots of the system response**, are transmitted back to the user through the web interface for immediate feedback.

---

## 1.2 Materials Required for the Prototype

The following components are required for the implementation of the prototype:

- **Quanser QUBE‑Servo 3**
- **Raspberry Pi 4 / Raspberry Pi 5** (for direct hardware interfacing)
- **Laboratory Server** (a personal computer or a lab computer)
- **HD USB Camera** (for live video streaming)

---

# 2. Prototype Block Diagram

Figure 1 illustrates the overall architecture of the remote laboratory prototype, showing the communication flow between the user interface, lab server, Raspberry Pi, and the Quanser QUBE‑Servo 3.

## System Architecture (Mermaid Diagram)

```mermaid
flowchart TD

A[Web Interface] --> B[Lab Server]
B --> C[Raspberry Pi Node]
C --> D[QUBE‑Servo 3 Hardware]

E[Video Camera] --> C
```

### Component Roles

**Web Interface**
- Allows users to enter desired servo angles.
- Streams live video of the experiment.
- Displays plots of measured servo angles for visual feedback.

**Lab Server**
- Acts as the bridge between remote users and lab equipment.
- Receives commands from the web interface.
- Routes commands to the appropriate hardware.
- Streams video and servo data back to the user.

**Raspberry Pi Node**
- Interfaces directly with the QUBE‑Servo 3 hardware.
- Executes control scripts.
- Sends servo angle data back to the lab server.

**Video Camera**
- Captures live video of the QUBE hardware.
- Streams the experiment to the remote user.

**QUBE‑Servo 3 Hardware**
- The physical device that executes the control experiment.
