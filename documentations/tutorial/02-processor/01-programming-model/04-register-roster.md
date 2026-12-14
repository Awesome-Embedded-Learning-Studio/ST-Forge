---
title: 寄存器名单与两个栈指针：MSP 与 PSP
description: 十六个寄存器的正式名单、名单之外要靠 MRS 与 MSR 才够得着的特殊寄存器，以及 R13 编号底下的分身术，主栈指针与进程栈指针怎么切换，咱们拿一段切换实验亲眼验证。
chapter: 2
order: 4
tags:
  - blue-pill
  - cortex-m3
difficulty: beginner
---

# 寄存器名单与两个栈指针：MSP 与 PSP

上一页的单步表里，咱们看着 SP 这一列动过两回，push 把它从 `0x20005000` 压低到了 `0x20004ff4`，pop 又把它送了回来。当时咱们把它当成一把指针看，这一页要讲的事是，R13 这个编号底下其实藏着两把指针。不过在讲它之前，咱们还得把寄存器的名单认全了，因为[开机第一张快照](./02-first-snapshot)的结尾留了句话，咱们当时还没把名单认全，正式的抄写就归这一页来办。名单上的不少寄存器，前两页的输出里都已经露过面了。

## 把名单正式抄下来

前两页咱们跑出的每一段输出，说的都是这批寄存器的事。咱们把名单集中抄在下面的表里，往后咱们读反汇编、看快照的时候，查的就是它。十六个 32 位的寄存器里，十三个是通用的，三个有各自的专职：

| 编号 | 名字 | 干什么 |
| --- | --- | --- |
| R0–R7 | 低寄存器 | 通用，16 位编码顺手就能用 |
| R8–R12 | 高寄存器 | 一样通用，16 位编码大多够不着 |
| R13 | SP | 栈指针，底下藏着 MSP 与 PSP 两把，本页就讲它 |
| R14 | LR | 链接寄存器，存函数回家的路 |
| R15 | PC | 程序计数器，指着下一条要取的指令 |

表里的名字咱们不用从零认起，专职的三位单步表里都见过。R13 在上一页的 push 与 pop 里动过，R14 在 blx 那一步装进了 `0x08000065` 这个带末位 1 的返回地址，R15 的步子咱们看着它一跳 2 字节、一跳 4 字节。R8 到 R12 的五位全程没露脸，因为 16 位的编码大多够不着它们，要等处理器本体的汇编那一篇用 32 位编码指令时，它们才正式上场（指令宽度和编码的底子，[本章开头那一页](./01-isa-and-microarchitecture)铺过了）。

名单之外还有一小撮特殊的寄存器，它们在 R 编号里没有自己的位置，读写走的是 mrs、msr 这一对指令，普通的数据处理指令碰不到它们<RefLink id="1" preview="PM0056 Rev 7, 2.1.3 节 Core registers：特殊寄存器经 MRS/MSR 访问" />。咱们已经打过照面的是两个。一个是状态三合一的 xPSR，单步表里的 xpsr 列一路从 `0x01000000` 走到了 `0x81000000` 又走了回来，下一页[一个字里住着三个寄存器](./05-xpsr-and-thumb)咱们逐位看它。另一个是管栈选择和特权级的 CONTROL，本页的后半段咱们就要亲手写它一回。剩下管中断屏蔽的 PRIMASK、BASEPRI、FAULTMASK 这一小组，它们的正面出场，要等到后面的异常与中断章节了。本章导览页报家当的时候说的“全部家当”，指的就是这十六个加上这一小撮。

## R13 的分身术：一个编号底下有两把指针

咱们再看单步表里动过的 SP，它其实只是半张牌。ARMv7-M 架构手册（文档编号 ARM DDI 0403E.e）在 B1.4.1 节写明了，处理器实现了一对分组（banked）的栈指针，其中主栈的一把叫 MSP（main stack pointer），进程栈的一把叫 PSP（process stack pointer），程序眼里的 SP，实际是这两把中被选中的一把<RefLink id="2" preview="ARM DDI 0403E.e, B1.4.1 节 The SP registers：SP banks SP_main 与 SP_process" />。分组的意思咱们说直白些，同一个编号底下各存各的值，切换的时候两把指针互不打扰。

当前顶在 R13 上的到底是哪一把，由 CONTROL 寄存器的栈选择位说了算。这个名字咱们得交代一下，Arm 的架构手册叫它 SPSEL，ST 的编程手册 PM0056 写的是 ASPSEL（active stack pointer selection），说的是同一位，也就是 CONTROL 的 bit1，咱们写 0 的时候用 MSP，写 1 的时候换成 PSP<RefLink id="1" preview="PM0056 Rev 7, 2.1.3 节，Table 10：bit 1 ASPSEL 选当前栈" />。复位默认选的是 MSP，而且复位只把 MSP 一个装好了初值，它的数从向量表第 0 项取，PSP 复位后的值是未知的，要等软件自己装进去了<RefLink id="2" preview="ARM DDI 0403E.e, B1.4.1 节：A reset selects and initializes SP_main" />。咱们回看开机快照，这些条款就都对上了：`sp` 和 `msp` 指的是同一个值 `0x20005000`，那是硬件从向量表里搬来的，`psp` 读出来的是 `0x00000000`。真芯片上的 PSP 复位后跟 R0 到 R12 一样装的是随机残值，快照里的这个 0 是模拟器给的干净开局，开机之前压根就没有人动过它的值。

咱们把这套选择关系画出来：

```mermaid
flowchart LR
    SP["R13，程序眼里的 SP"] --> SEL{"CONTROL 的 bit1<br/>（Arm 手册叫 SPSEL，PM0056 叫 ASPSEL）"}
    SEL -- "0，复位默认" --> MSP["MSP，主栈指针<br/>复位时从向量表第 0 项装入"]
    SEL -- "1" --> PSP["PSP，进程栈指针<br/>复位后未知，软件自己装"]
```

还有一条边界咱们顺手记下，手册里的写法很直白，Handler 模式永远用的是 MSP，咱们在这一模式下读它是零、写它也不生效，异常进出的时候硬件自己更新 CONTROL<RefLink id="1" preview="PM0056 Rev 7, 2.1.3 节：In Handler mode this bit reads as zero and ignores writes" />。所以分身术只在 Thread 模式里归软件管，[Thread 与 Handler](./07-thread-and-handler)讲换班的时候，咱们会再碰见它的。

### 切一回试试

切换的条款咱们读完了，接下来咱们动手切一回。咱们写一段 psp.s，把 PSP 安到 SRAM 中段一个自选的地址上，再动一动 CONTROL 的选择位，压一次栈看看落点换了没有：

```asm
    .syntax unified
    .cpu cortex-m3
    .thumb

    .section .isr_vector, "a", %progbits
    .align 2
    .word 0x20005000
    .word Reset_Handler

    .section .text
    .thumb_func
    .global Reset_Handler
Reset_Handler:
    ldr  r0, =0x20000800      /* r0 = where the process stack will live */
    msr  psp, r0              /* PSP := 0x20000800 */
    movs r1, #2               /* CONTROL.SPSEL = 1: thread mode uses PSP */
    msr  control, r1
    isb                       /* let the SP switch settle, as ARM advises */
    push {r4}                 /* this push now lands on PSP, not MSP */
    mrs  r2, msp              /* r2 = 0x20005000, MSP untouched */
    mrs  r3, psp              /* r3 = 0x200007fc, PSP moved down by 4 */
park:
    b    park
```

两行 msr 才是咱们的主角，头一行给 PSP 装好了值，第二行把 CONTROL 的栈选择位写成 1（`#2` 就是 bit1），从紧跟着的指令起，Thread 模式就用上了 PSP。msr 后面跟着的 isb 咱们得介绍一下，isb 的全名是指令同步屏障，PM0056 在讲 CONTROL 的地方写明，软件换了栈指针之后，必须紧跟的是一条 isb，保证它后面的指令用新栈指针执行<RefLink id="1" preview="PM0056 Rev 7, 2.1.3 节：software must use an ISB instruction immediately after the MSR instruction" />。这是 ARM 给的硬要求，咱们从第一回切换就照做，顺手把习惯养成了。

接着轮到的是 push {r4}，指令跟上一页压栈用的是同一条，咱们一个字都没改过它，落点却换到了另一把指针上。链接用的还是[上一页](./03-single-step)那个八行的极简链接脚本 f103.ld，咱们把它编出来跑：

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o psp.o psp.s
$ arm-none-eabi-ld -T f103.ld -o psp.elf psp.o
$ /home/charliechen/micro-forge/build/micro-forge run psp.elf \
    --max-steps 10 --snapshot-json psp_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → psp_snap.json
$ jq '.cpu | {mode, pc, sp, msp, psp, control, r2: .regs.r2, r3: .regs.r3}' psp_snap.json
{
  "mode": "thread",
  "pc": "0x08000022",
  "sp": "0x200007fc",
  "msp": "0x20005000",
  "psp": "0x200007fc",
  "control": "0x00000002",
  "r2": "0x20005000",
  "r3": "0x200007fc"
}
```

咱们对着快照数一遍。`psp` 从 `0x20000800` 走到了 `0x200007fc`，压一个寄存器低了 4 字节，`sp` 也跟着它走了，说明当前生效的确实是 PSP。`msp` 还是原来的 `0x20005000`，它的值纹丝没动，两把指针各存各的值，这就是咱们要看的分组。`control` 变成了 `0x00000002`，栈选择位到岗了。r2 和 r3 是 mrs 读回来的两把指针，一个读的是 MSP，一个读的是 PSP，跟快照里的同名字段对了个整整齐齐。R13 的编号只有一个，底下的指针却有两把，咱们亲手把它切过一回了。

### 两把指针各管什么

切换的机制咱们玩熟了，剩下的问题是分工。psp.s 之前的所有代码，黄金模板的呼吸灯也好，上一页的 tour.elf 也好，过的全是 MSP 的日子。裸机程序的一根栈从上电用到断电，一把 MSP 就够了，PSP 是没有人碰过的，开机快照里的那个 0 就是它闲着的证据。咱们还得认 MSP 的另外一重身份，进了异常以后硬件会强制换用它，所以异常处理从来都走在主栈上，[Thread 与 Handler](./07-thread-and-handler)看换班现场的时候，咱们能亲眼把它确认了。

PSP 是给多任务准备的。到了后面的 RTOS 章节，每个任务有自己的栈，任务在 Thread 模式里跑、用的是 PSP，内核跟异常处理用的还是 MSP，任务栈和系统栈各走各的、谁也压不着谁，切换任务的时候只需要换一把 PSP（那边的课程把处理器给 RTOS 的家当点了一遍，再逐行读上下文切换的代码）。为什么要这样分，上下文具体怎么换，到了那边咱们逐行看，分身的切换机制咱们这页已经亲手切过一遍了。

真板上这批读数长什么样，咱们还没看过，模板咱们就留在这儿：

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，接上了 ST-Link 再用调试器读寄存器）。
要观察什么：咱们让程序在 main 的空转处停住，请调试器把 MSP、PSP 和 CONTROL 的读数报给咱们。
预期现象：咱们应当看到 MSP 在 20 KB SRAM 的顶端 `0x20005000` 附近，PSP 和 CONTROL 保持复位以来的值，跟咱们模拟器快照里的同名字段对得上。
手册依据：PM0056 Rev 7 第 2.1.3 节（复位把向量表第 0 项的值装进了 MSP），Armv7-M 架构手册 B1.4.1 节（复位只选中了 SP_main 并把它初始化）。
记录：这行写的是预期，咱们还没在开发板上看过读数。
:::

名单和栈指针都认完了，还剩那撮特殊寄存器里最出戏的一个。单步表的 xpsr 列为什么一会儿是 `0x01000000`、一会儿是 `0x81000000`，一个 32 位的字里怎么住得下三个寄存器，下一页[一个字里住着三个寄存器](./05-xpsr-and-thumb)咱们逐位看。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.1.3 Core registers, Table 10"
    quotes="Bit 1 ASPSEL: Active stack pointer selection. Selects the current stack: 0: MSP is the current stack pointer, 1: PSP is the current stack pointer. In Handler mode this bit reads as zero and ignores writes. || When changing the stack pointer, software must use an ISB instruction immediately after the MSR instruction."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="Arm"
    year="2014"
    chapter="B1.4.1 The SP registers"
    quotes="The stack pointer, SP, banks SP_main and SP_process. The current stack depends on the mode and, in Thread mode, the value of the CONTROL.SPSEL bit. || A reset selects and initializes SP_main."
  />
</ReferenceCard>
