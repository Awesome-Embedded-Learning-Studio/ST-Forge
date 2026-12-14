---
title: 复位时硬件定了哪些事
description: 复位信号撤掉后一条指令还没执行时，处理器和外设的寄存器各是什么状态、谁定的：SP 与 PC 由硬件从向量表搬入，R0 到 R12 是未知值，时钟默认内部 8 MHz。
chapter: 5
order: 1
tags:
  - blue-pill
  - cortex-m3
  - boot
difficulty: intermediate
---

# 复位时硬件定了哪些事

咱们在[处理器站拍开机快照](../../02-processor/01-programming-model/02-first-snapshot)时看过复位后第 0 步的 CPU 状态，里面有几个数是硬件亲手放进寄存器的。这一页是本章的头一页，咱们要把它摊开讲全：复位信号撤掉以后，您手里的芯片一条指令都还没执行，处理器和外设的寄存器各是什么状态，咱们也要说清是谁定的。清单念清楚了，后面读启动文件、看 SystemInit 的改动，您才有得对照。

## 定这些事的其实是两层

咱们来数谁有资格定复位后的状态，其实有两层。

第一层是架构定的。Armv7-M 架构手册的复位行为一节写了一段叫 TakeReset 的伪代码，复位信号一撤的话，处理器就照着它的步骤一步步执行，内核寄存器的状态就是它定的<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.5 Reset behavior, TakeReset() 伪代码" />。这段伪代码咱们在处理器站念过一遍，这一页咱们把它剩下的部分也念完。

第二层是芯片厂的。Cortex-M3 只是芯片里的处理器核，外围的 RCC、GPIO、Flash 接口都是 ST 自己设计的。所以这些寄存器的复位值，是 ST 在参考手册里逐个写成的 Reset value 一行<RefLink id="2" preview="RM0008, 7.3.1：RCC_CR 的 Reset value 行" />。您翻 RM0008 每一章的寄存器描述，都会看到它的 Reset value 行，它就是芯片层给出的开局承诺。

复位的种类也不止一种，咱们把类别数一遍。RM0008 把复位分成了三类：系统复位、电源复位、备份域复位<RefLink id="3" preview="RM0008, 7.1 Reset：三类复位" />。系统复位把几乎所有的寄存器放回复位值，例外是 RCC 里的几个复位标志和备份域里的寄存器。要是您想问这几类复位从哪来，处理器那一侧也有对应的话：Cortex-M3 技术参考手册列了 PORESETn、SYSRESETn、nTRST 三个复位输入，不同的输入组合出上电复位、系统复位、调试复位几种模式<RefLink id="4" preview="ARM DDI 0337E, 6.2 Resets、6.3 Cortex-M3 reset modes" />。软件想主动复位芯片的话，写的也是架构手册里 AIRCR 寄存器的 SYSRESETREQ 位<RefLink id="5" preview="ARM DDI 0403E.e, B1.5.16 Reset management" />。这一页咱们主要看最常见的上电复位，另外几种到用到的时候再展开。

```mermaid
flowchart TD
    A["上电或 NRST 拉低<br/>（复位脉冲至少 20 微秒）"] --> B{复位信号撤掉}
    B --> C["架构层<br/>TakeReset() 伪代码定内核寄存器"]
    B --> D["芯片层<br/>每个外设寄存器的 Reset value 行"]
    C --> E["SP、PC 从向量表搬入<br/>R0 到 R12 是未知值"]
    D --> F["RCC_CR = 0x0000 XX83<br/>时钟默认内部 8 MHz"]
    D --> G["GPIO 进输入浮空<br/>NVIC 中断使能全 0"]
    E --> H[从 Reset_Handler 取第一条指令]
    F --> H
    G --> H
```

## 内核这边：哪些寄存器有准数，哪些没有

TakeReset 伪代码咱们逐段念。它把处理器的状态放进 Thread 模式和特权档（Thread 模式是处理器平时跑应用程序的运行档，特权档是能碰到全部寄存器的权限级，这套划分咱们在处理器站展开过），接着把 PRIMASK、FAULTMASK、BASEPRI 这几个管中断屏蔽的寄存器清零，也就是说复位后什么都不屏蔽。然后它把 512 个异常的活动标志全部清零。接下来两行是这一页的主角：

```text
for i = 0 to 12
    R[i] = bits(32) UNKNOWN;
```

R0 到 R12 这十三个通用寄存器的状态呢，架构手册写明了复位后是未知值（UNKNOWN）。未知值的意思是手册不给承诺，咱们上电读出来的是随机的残值。跟它们一起归入未知值的还有 APSR 的标志位（APSR 是程序状态寄存器里装比较标志的那一部分，N、Z、C、V 这些比较的结果就记在里面），手册在同一章写了 flags 在复位后 UNKNOWN<RefLink id="1" />。

有准数的是这几个。手册数向量表用的是 32 位一个词，一个词其实就是四个字节，咱们把处理器站快照的四个值挨个换算成人话<RefLink id="1" />：

| 快照里的值 | 人话 |
| --- | --- |
| `sp = 0x20005000` | 栈指针指着 SRAM 的顶（0x20000000 加 0x5000），这个数是硬件从向量表第 0 个词里搬进来的 |
| `pc = 0x080001d4` | 程序计数器指着 Flash 里 Reset_Handler 的第一条指令，这个数是硬件从向量表第 1 个词里搬进来的 |
| `lr = 0xffffffff` | 返回地址寄存器装着一个非法的异常返回值，念出来的意思是：还没谁调用过谁，回家的路不存在 |
| `xpsr = 0x01000000` | 程序状态寄存器只有第 24 位是 1，那是 T 位，表示处理器在 Thumb 状态，这个 1 是从向量第 1 个词的末位继承来的 |

快照里 R0 到 R12 一排整齐的 0，其实是模拟器给的干净开局，架构并没有这么承诺，这一点咱们在处理器站的快照页核对过。真实芯片上这些寄存器装的是残值，所以启动代码想用哪个就得给它装值，咱们写代码的时候不赌初值。

## 向量表的头两个词怎么进 SP 和 PC

SP 和 PC 的来路，咱们从伪代码里读出来。向量表的位置由 VTOR 寄存器指，VTOR 的复位值是 0x00000000，所以上电时向量表就摆在 0 地址<RefLink id="6" preview="ARM DDI 0403E.e, B3.2.5 VTOR：TBLOFF 复位为零" />。至于 0 地址上映的是哪块存储，那由 BOOT 引脚的状态定：把 0 地址想成一扇窗，BOOT 引脚决定窗外映向 Flash 还是别的存储，咱们到下一页[三种启动模式与 0 地址那扇窗](./02-boot-modes)再展开。TakeReset 接着做的事是：它从向量表头一个词读出栈顶装进 SP，再从第二个词读出它的跳转目标，末位的那个 1 剥下来置进 T 位，剩下的偶数地址装进 PC，取指令的事，排在这一切的后面<RefLink id="1" />。RM0008 那边也写了一句对应的话，复位服务例程的向量固定在内存映射的 0x0000_0004，咱们把它读给您<RefLink id="3" />。

向量表头两个词的值咱们不用猜，反汇编黄金模板的固件就能看到。objdump 会把整张向量表都给咱们排出来（其实它一路排到 0x8000100 那行为止），这里咱们只贴头两个词所在的头两行：

```bash
.dsh/rewrite/tools/firmware_probe.sh objdump -s -j .isr_vector
```

```output
/home/charliechen/ST-forge/.dsh/rewrite/firmware/build/STM32F1.elf:     file format elf32-littlearm

Contents of section .isr_vector:
 8000000 00500020 d5010008 1d020008 1d020008  .P. ............
 8000010 1d020008 1d020008 1d020008 00000000  ................
```

输出的头两个词是 `00500020` 和 `d5010008`，咱们按小端读它们。这颗芯片把低位字节放在低地址，所以四个字节倒过来读，读出来的就是 `0x20005000` 和 `0x080001d5`。第一个词进了 SP，第二个词末位的 1 进了 T 位，剥干净后的 `0x080001d4` 进了 PC，正好对上快照里的读数。数字和硬件的动作对上了，咱们读启动文件就有底气。

## 时钟这边：上电默认跑在内部 8 MHz 上

指令跑起来的时候，靠的是时钟在打拍子，那上电的一刻是谁在打？咱们去 RCC 的复位值里找答案，把 RCC_CR（时钟控制寄存器）的复位值行抄下来就是 `0x0000 XX83 where X is undefined`<RefLink id="2" />。X 占的是校准值 HSICAL[7:0] 的八个位，每颗芯片出厂时量好的数，上电自动装了进去，量了多少手册不给承诺，所以写成未定义。除了校准的八个位，其余的位都定好了，咱们写了个小程序把每一位对应的开关列出来：

```bash
cd .dsh/rewrite/scratch/01-what-reset-sets
python3 rcc_cr_reset.py
```

```output
RCC_CR reset value = 0x0000 XX83，确定的位按 0x83 列出
bit[31] = 0  保留（必须保持复位值）
bit[30] = 0  保留（必须保持复位值）
bit[29] = 0  保留（必须保持复位值）
bit[28] = 0  保留（必须保持复位值）
bit[27] = 0  保留（必须保持复位值）
bit[26] = 0  保留（必须保持复位值）
bit[25] = 0  PLLRDY  PLL 时钟就绪标志
bit[24] = 0  PLLON   PLL 使能
bit[23] = 0  保留（必须保持复位值）
bit[22] = 0  保留（必须保持复位值）
bit[21] = 0  保留（必须保持复位值）
bit[20] = 0  保留（必须保持复位值）
bit[19] = 0  CSSON   时钟安全系统使能
bit[18] = 0  HSEBYP  HSE 外部时钟旁路
bit[17] = 0  HSERDY  HSE 就绪标志
bit[16] = 0  HSEON   HSE 振荡器使能
bit[15] = X（手册写 undefined）  HSICAL[7] 内部 8 MHz RC 出厂校准值
bit[14] = X（手册写 undefined）  HSICAL[6] 内部 8 MHz RC 出厂校准值
bit[13] = X（手册写 undefined）  HSICAL[5] 内部 8 MHz RC 出厂校准值
bit[12] = X（手册写 undefined）  HSICAL[4] 内部 8 MHz RC 出厂校准值
bit[11] = X（手册写 undefined）  HSICAL[3] 内部 8 MHz RC 出厂校准值
bit[10] = X（手册写 undefined）  HSICAL[2] 内部 8 MHz RC 出厂校准值
bit[ 9] = X（手册写 undefined）  HSICAL[1] 内部 8 MHz RC 出厂校准值
bit[ 8] = X（手册写 undefined）  HSICAL[0] 内部 8 MHz RC 出厂校准值
bit[ 7] = 1  HSITRIM[4] HSI 微调位，复位默认 16 = 0b10000 的最高位
bit[ 6] = 0  HSITRIM[3] HSI 微调位，复位默认 16 = 0b10000
bit[ 5] = 0  HSITRIM[2] HSI 微调位，复位默认 16 = 0b10000
bit[ 4] = 0  HSITRIM[1] HSI 微调位，复位默认 16 = 0b10000
bit[ 3] = 0  HSITRIM[0] HSI 微调位，复位默认 16 = 0b10000
bit[ 2] = 0  保留
bit[ 1] = 1  HSIRDY  内部 8 MHz RC 就绪标志
bit[ 0] = 1  HSION   内部 8 MHz RC 使能
```

咱们把清单念成话：上电后只有内部 8 MHz 的 RC 振荡器开着，而且已经就绪（HSION 和 HSIRDY 都是 1），外部晶振 HSE 是关着的，PLL 倍频器也是关着的。微调位的默认值是 16，手册写明了它能帮 HSI 修到 8 MHz 上下百分之一以内<RefLink id="2" />。

其实只有振荡器还不够，系统时钟选的是谁，咱们还得看 RCC_CFGR（时钟配置寄存器）。它的复位值是 0x0000 0000<RefLink id="7" preview="RM0008, 7.3.2：RCC_CFGR 的 Reset value 行" />，咱们照位定义读它，读到的 SW 位是 00，手册写的就是 HSI selected as system clock，分频档 HPRE、PPRE1、PPRE2 也都在最小的 1 分频<RefLink id="7" />。所以上电那一刻 SYSCLK、HCLK、APB 时钟全是内部 8 MHz，HSI 信号本身的来路，RM0008 的 7.2.2 节写明了是内部 8 MHz 的 RC 振荡器<RefLink id="8" preview="RM0008, 7.2.2 HSI clock：内部 8 MHz RC" />。处理器站快照里 clock 报的 64 MHz，对上这一页的复位原点 8 MHz，中间隔着 SystemInit 和 HAL 后来做的倍频。时钟怎么爬到 72 MHz，本站的时钟树一章正面讲。

## 外设这边：每个寄存器都有一行 Reset value

外设寄存器的复位状态，规则很简单：RM0008 每章的寄存器描述里都写一行 Reset value，系统复位以后它们就回到各自的复位值，咱们挑几处要用的看一眼。

GPIO 在复位后进的是输入浮空模式，手册写的是 CNFx[1:0]=01b、MODEx[1:0]=00b，也就是引脚既不输出也不上拉的意思，JTAG 用到的五个引脚另有上拉下拉的安排<RefLink id="9" preview="RM0008, 9.1.1 GPIO：复位后输入浮空" />。这就是为什么咱们写点灯代码时要动手配引脚的方向，复位给的开局谁也点不亮。

NVIC 的中断使能寄存器 ISER，它的复位值是 0x0000 0000<RefLink id="10" preview="PM0056, 4.3.2 NVIC_ISERx：Reset value 0x0000 0000" />，也就是所有外设中断上电时一个都没开的意思。SysTick 能按时敲进来的本事，是 HAL 后来把使能位置起来的，节拍链路的全程咱们在异常与中断站追过。

也有一类寄存器不在系统复位的管辖里，咱们来认一下。备份域（RTC 和备份寄存器所在的那块）有自己的供电和自己的复位，系统复位动不了它，所以 RTC 断电重启还记得时间，靠的就是这个<RefLink id="3" />。另外 RCC_CSR（控制状态寄存器）里的六个复位标志也在例外的名单上，系统复位是清不掉它们的<RefLink id="11" preview="RM0008, 7.3.10 RCC_CSR：复位标志位" />。

复位完还能查到刚才发生的是哪种复位的线索吗？能的，六个标志记下了答案，咱们挨个认它们的名字：LPWRRSTF 记低功耗复位、WWDGRSTF 记窗口看门狗复位、IWDGRSTF 记独立看门狗复位、SFTRSTF 记软件复位、PORRSTF 记上电复位、PINRSTF 记引脚复位，硬件按实际发生的那次复位把对应的位置起来，想清掉的话，软件就往 RCC_CSR 的 RMVF 位写 1，这个位的专职就是清除复位标志，您在 RCC_CSR 的位定义表里能找到它<RefLink id="11" />。您拿调试器进去读这个寄存器，上一次芯片为什么重启就有答案了。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：复位刚落地、任何软件还没跑的时候，咱们读 RCC_CSR 和 RCC_CR 的读数。
预期现象：咱们读 RCC_CSR，应当能看到 PORRSTF 和 PINRSTF 置起了 1，这说明刚才是上电加引脚的复位。咱们读 RCC_CR，低八位读出的应当是 0x83，HSICAL 的八个位在每颗芯片上可以不一样。
手册依据：RM0008 的 7.3.10 写了六个复位标志由硬件按复位来源置位，7.3.1 写了 RCC_CR 的复位值 0x0000 XX83。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 开局清单收拢

复位的开局，其实是架构定一半、芯片厂定一半。内核寄存器里 SP、PC、T 位、中断屏蔽的值有准数，来路是 TakeReset 伪代码加上向量表的头两个词。R0 到 R12 和 APSR 的标志是未知值，所以咱们写软件不赌它们。外设寄存器各自回到手册的复位值，时钟停在内部 8 MHz 的原点上，中断是全关的，引脚是浮空的。您手里的清单齐了，下一页咱们看 0 地址那扇窗，BOOT 引脚会替咱们决定它映到 Flash，还是映到别的存储。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="B1.5.5 Reset behavior, TakeReset() 伪代码"
    quotes="for i = 0 to 12, R[i] = bits(32) UNKNOWN || SP_main = MemA_with_priv[vectortable, 4, AccType_VECTABLE] AND 0xFFFFFFFC<31:0> || LR = 0xFFFFFFFF<31:0> || tmp = MemA_with_priv[vectortable+4, 4, AccType_VECTABLE]; EPSR.T = tbit; BranchTo(tmp AND 0xFFFFFFFE<31:0>) || The flags are UNKNOWN on reset"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="7.3.1 Clock control register (RCC_CR)"
    quotes="Reset value: 0x0000 XX83 where X is undefined. || The default value is 16, which, when added to the HSICAL value, should trim the HSI to 8 MHz ± 1%."
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="7.1 Reset（7.1.1 系统复位、7.1.2 电源复位、7.1.3 备份域复位）"
    quotes="There are three types of reset, defined as system reset, power reset and backup domain reset. || A system reset sets all registers to their reset values ... except the reset flags in the clock controller CSR register and the registers in the Backup domain || The RESET service routine vector is fixed at address 0x0000_0004 in the memory map."
  />
  <ReferenceItem
    id="4"
    author="Arm Limited"
    title="Cortex-M3 r1p1 Technical Reference Manual, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="6.1 Clocking、6.2 Resets、6.3 Cortex-M3 reset modes"
    quotes="The processor has three reset inputs. ... Power-on reset: Reset at power up, full system reset. Cold reset."
  />
  <ReferenceItem
    id="5"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="B1.5.16 Reset management"
    quotes="The control bit SYSRESETREQ requests a reset by an external system resource. ... SYSRESETREQ is required to cause a Local reset."
  />
  <ReferenceItem
    id="6"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="B3.2.5 Vector Table Offset Register, VTOR"
    quotes="An implementation can include configuration input signals that determine the reset value of the TBLOFF field, otherwise it resets to zero."
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="7.3.2 Clock configuration register (RCC_CFGR)"
    quotes="Reset value: 0x0000 0000 || Bits 1:0 SW: ... 00: HSI selected as system clock"
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="7.2.2 HSI clock"
    quotes="The HSI clock signal is generated from an internal 8 MHz RC Oscillator and can be used directly as a system clock"
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="9.1.1 General-purpose I/O (GPIO)"
    quotes="During and just after reset, the alternate functions are not active and the I/O ports are configured in Input Floating mode (CNFx[1:0]=01b, MODEx[1:0]=00b). || The JTAG pins are in input PU/PD after reset"
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.3.2 Interrupt set-enable registers (NVIC_ISERx)"
    quotes="Reset value: 0x0000 0000"
  />
  <ReferenceItem
    id="11"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx Reference Manual"
    publisher="ST"
    year="2021"
    chapter="7.3.10 Control/status register (RCC_CSR)"
    quotes="Reset value: 0x0C00 0000, reset by system Reset, except reset flags by power Reset only. || Bit 27 PORRSTF: POR/PDR reset flag ... Set by hardware when a POR/PDR reset occurs."
  />
</ReferenceCard>
