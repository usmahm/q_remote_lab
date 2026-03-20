
# My Understanding of the Project and Equipment Requirements

**Prepared for:** Quanser Lab  
**Prepared by:** Ahmad Usman  
**Date:** February 5, 2026  

---

## 1. My Understanding of the Remote Robotics Laboratory

In the world of control systems and robotics, hands-on experience is the "gold standard." However, high-end hardware like Quanser QUBEs, QCars, and Drones are expensive, delicate, and usually locked in a physical room.

We are building a **Remote Laboratory Ecosystem** that breaks these barriers. Our goal is to transform physical lab hardware into a **24/7 digital service**, allowing students and researchers to execute real-world experiments from a web browser, anywhere in the world.

Following your recommendation, I registered on the EPFL remote laboratory platform and I started going through the available MOOC modules integrated with EELab to familiarize myself with the system.

### 1.1 Project Vision

We are moving beyond simple simulations. While a "digital twin" provides a clean environment, our platform gives users access to **physical reality**. Students will be able to upload controllers, adjust parameters in real-time, and watch their code move actual hardware via high-definition, low-latency video feeds.

### 1.2 Key Pillars of the System

- **Universal Accessibility:**  
  A unified web-based interface will allow users to book time slots and gain secure, exclusive access to laboratory equipment that would otherwise be geographically or financially inaccessible.

- **Real-Time Interaction:**  
  Robust communication protocols such as **MQTT** and **TCP/IP** will bridge the gap between a user’s local environment and remote actuators, ensuring that control actions are reflected on the hardware with minimal latency.

- **Scalable Infrastructure:**  
  Inspired by established remote laboratory models such as those used in EPFL control laboratories, the system will support large cohorts of students through intelligent scheduling, queuing, and resource allocation.

- **Hardware Diversity:**  
  The laboratory will support multiple classes of robotic platforms, enabling a wide range of experiments:

  - **QUBE-Servo 2:** Fundamental control theory, system identification, and inverted pendulum experiments.
  - **QCar and Mobile Robots:** Ground vehicle navigation, perception, and autonomous driving research.
  - **Drones:** Three-dimensional flight dynamics, aerospace control, and multi-axis stabilization.

The successful implementation of this system will result in a **Remote Laboratory**. This paradigm eliminates the requirement for physical presence or personal ownership of robotic hardware, significantly increasing equipment utilization while democratizing access to advanced experimentation facilities.

---

## 2. Equipment Outline for the Remote Robotics Laboratory

### 2.1 Lab Servers (Control Servers)

Dedicated laboratory desktops or industrial mini-PCs will serve as **edge servers** responsible for direct hardware control. These servers translate authenticated remote user commands into safe, scheduled, and logged interactions with physical devices. They also manage experiment execution, data logging, and session isolation.

### 2.2 Embedded Controllers (On-Device Control)

Each robotic platform will incorporate an onboard embedded controller responsible for low-level control, sensor acquisition, and actuator interfacing. These controllers communicate with the lab servers to receive high-level commands.

Examples include:

- NVIDIA Jetson Orin series  
- Raspberry Pi 4  
- Raspberry Pi 5  

### 2.3 Vision and Streaming Equipment

This is essential for remote experimentation. The cameras provide **first-person and overview perspectives** of the experiments, enabling users to observe system behavior in real time.

Examples include:

- **USB Cameras:** Logitech C920, Logitech Brio  
- **CSI Cameras:** Sony IMX219-based camera modules  

### 2.4 Networking and Communication Hardware

A reliable and low-latency network infrastructure is required to ensure **real-time responsiveness and system stability**. This includes:

- Dedicated laboratory routers  
- Managed Ethernet switches  
- Wired Ethernet connections for all critical hardware  

### 2.5 Safety, Power, and Physical Laboratory Infrastructure

To protect equipment and ensure continuous operation, appropriate power and safety infrastructure is required. This includes:

- Uninterruptible Power Supplies (UPS)  
- Surge protectors  
- Rigid mounting stands for robots  
- Camera mounts and fixed experiment rigs  
