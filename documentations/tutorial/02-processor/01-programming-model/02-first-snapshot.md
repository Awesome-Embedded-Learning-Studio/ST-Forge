---
title: 开机第一张快照：SP 和 PC 是硬件从向量表里搬进来的
description: 用 micro-forge 拍下复位后第 0 步的 CPU 状态，逐项对数：SP 与 PC 从向量表的头两个词里来，LR 的复位值是个非法异常返回值，R0 到 R12 复位后其实是未知值。
chapter: 2
order: 2
tags:
  - blue-pill
  - cortex-m3
difficulty: beginner
---

# 开机第一张快照：SP 和 PC 是硬件从向量表里搬进来的

[上一页](./01-isa-and-microarchitecture)把合同和房子分了家：软件可以依赖什么写在 ARMv7-M 里，流水线几级、总线怎么接是 Cortex-M3 这栋房子自己的施工方案。这一页咱们就站在上电那一瞬间，回答一个前面一直悬着的问题：Reset_Handler 的第一条指令还没执行的时候，处理器里的寄存器是什么状态？答案会让您意外一下，其中最要紧的 pc 和 sp 两个数，是硬件上电自己搬进去的，咱们写的软件没有一行碰过它们。

## 拍快照的仪器

仪器咱们在[工具链那一章的模拟器上手页](../../01-toolchain/micro-forge)已经认过了，这里只捡这一页用得上的部分。咱们用得上的是 `run` 子命令，它带的两个参数天天要碰：`--max-steps N` 限定的是最多跑 N 条指令，`--snapshot-json 文件名` 在结束时把 CPU 的状态整份导出成 JSON，导出来的 JSON 咱们交给命令行里筛 JSON 的工具 jq 读。它的招数还是那一页说的那套：从复位重新起跑、限定条数、拍一张快照。

咱们跑一趟五十万步的长活儿来验仪器，看看黄金模板在模拟器里跑起来的样子：

```console
$ /home/charliechen/micro-forge/build/micro-forge run \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --max-steps 500000 --snapshot-json gt500k.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → gt500k.json
$ jq '{mode: .cpu.mode, pc: .cpu.pc, sp: .cpu.sp, cycles: .run.cycles,
       systick: .peripherals.systick, clock: .clock}' gt500k.json
{
  "mode": "thread",
  "pc": "0x080002b4",
  "sp": "0x20004fd0",
  "cycles": 500000,
  "systick": {
    "ctrl": "0x00010007",
    "load": "0x0000f9ff",
    "val": "0x000030e2"
  },
  "clock": {
    "sysclk": 64000000,
    "hclk": 64000000,
    "apb1": 32000000,
    "apb2": 64000000
  }
}
$ arm-none-eabi-gdb -batch /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    -ex "info symbol 0x080002b4"
...（本机 gdb 的 Python 告警，黄金模板那一章认过它，略去）...
HAL_GetTick + 4 in section .text
```

咱们对着这串数验收仪器。`load` 的值是 `0x0000f9ff`，十进制的 63999，正是 HAL 给 64 MHz 配 1 毫秒心跳的重装值（64000000 除 1000 减 1），`ctrl` 末尾的 7 是使能加中断加内核时钟，`clock` 报的 64 MHz，说明 SystemClock_Config 真的跑过了。上电时的默认可是 8 MHz。咱们也别放过 `ctrl` 高位的那个 1，它是 COUNTFLAG 的身影、计数器至少绕完过一圈的记号：五十万步对六万四的圈长，绕了七圈多，SysTick 的中断一直在响。PC 停在了 `0x080002b4`，调试器 GDB 说它停在 HAL_GetTick 的函数体里，主循环的 `HAL_Delay` 正在数着毫秒等下一次翻转。仪器咱们验收通过了，往后咱们放心拿它当主力。

验收过了仪器，第一张快照咱们拍在 N 等于 0 的地方，也就是一条指令都还没执行的时候，对象就是刚跑完这趟的黄金模板固件，那套把工程骨架逐个文件摊开讲过的 STM32 HAL 模板固件。把 N 条指令之后的快照连拍一串，就成了后面[单步表那一页](./03-single-step)要用的表：

```console
$ /home/charliechen/micro-forge/build/micro-forge run \
    /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf \
    --max-steps 0 --snapshot-json step0.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → step0.json
$ jq '.cpu' step0.json
{
  "state": "Running",
  "mode": "thread",
  "pc": "0x080001d4",
  "lr": "0xffffffff",
  "sp": "0x20005000",
  "xpsr": "0x01000000",
  "primask": "0x00000000",
  "basepri": "0x00000000",
  "faultmask": "0x00000000",
  "control": "0x00000000",
  "msp": "0x20005000",
  "psp": "0x00000000",
  "regs": {
    "r0": "0x00000000",
    "r1": "0x00000000",
    "r2": "0x00000000",
    "r3": "0x00000000",
    "r4": "0x00000000",
    "r5": "0x00000000",
    "r6": "0x00000000",
    "r7": "0x00000000",
    "r8": "0x00000000",
    "r9": "0x00000000",
    "r10": "0x00000000",
    "r11": "0x00000000",
    "r12": "0x00000000"
  }
}
```

## 逐项对数：每个数都有出处

咱们挨个对数。`pc` 指的是 `0x080001d4`，黄金模板那一章咱们用 GDB 问过 Reset_Handler 的地址，问出来的就是这个数。`sp` 指的是 `0x20005000`，黄金模板的链接脚本把板上那 20 KB SRAM 划了出来、栈顶就放在末尾（0x20000000 加 0x5000 正好是栈顶），也正是向量表第 0 个词的落点。

快照里的 pc 和 sp 都有着落，来路是同一个：硬件上电亲手把它们搬了进去。处理器上电复位后照 ARMv7-M 架构手册复位行为一节里 TakeReset 伪代码的动作走了一遍，咱们把这个动作一句句念给您。它读向量表的头一个词，把读出的数装进了 SP。它读的第二个词是跳转目标，地址的末位清零之后才进 PC，取指令排在这一切的后面<RefLink id="1" preview="ARM DDI 0403E.e, B1.5.5 Reset behavior, TakeReset() 伪代码" />。向量表这个词咱们在这里正式认识一下：它就是摆在内存开头的一张入口表，第 0 个词给的是栈顶，往后的词给各个异常和中断的入口，手册的向量表格式一节给的是同一张表<RefLink id="2" preview="ARM DDI 0403E.e, B1.5.3 The vector table, Table B1-5：word offset 0 是 SP_main 的复位值" />。上电取向量的 0 地址里会有内容，是因为 0 地址上映的是哪块存储并不固定，BOOT 引脚决定同一个 0 地址映到 Flash 还是别处，来龙去脉咱们在[内存映射一章的启动窗那页](../../03-memory/01-memory-map/03-boot-window)已经看过了。咱们把这段搬运画出来：

```mermaid
flowchart TD
    A[上电复位] --> B["从 0x00000000 读头一个词<br/>SP = 0x20005000"]
    A --> C["从 0x00000004 读第二个词<br/>0x080001d5，末位的 1 被剥掉"]
    C --> D["PC = 0x080001d4<br/>T 位按末位的 1 置成 1"]
    D --> E[从 Reset_Handler 取第一条指令]
```

第二个词咱们对着看。黄金模板那一章咱们用反汇编工具 objdump 抠出过 Flash 开头的头两个词，咱们读到的数是 `00500020` 和 `d5010008`，按小端读回来的数正是 `0x20005000` 和 `0x080001d5`。快照里的 PC 是 `0x080001d4`，跟第二个词差了一个末位的 1。这个 1 是 Thumb 的标记位，硬件把值装进 PC 的时候把它剥掉了，剥下来的那个 1 顺手置进了 T 位，所以快照里 `xpsr` 的值才有 `0x01000000`。位本身的用场，咱们到 [xPSR 与 Thumb 位那一页](./05-xpsr-and-thumb)（讲一个 xPSR 字里住着 APSR、IPSR、EPSR 三个视图的那页）正面讲，这一页咱们只认它一眼：咱们往 PC 里装地址的时候末位要带着 1，PC 里存的却是干净的偶数地址。

`lr` 的值是 `0xffffffff`。TakeReset 伪代码里写的是把 LR 预置成这个非法的异常返回值，咱们读它的意思是，复位之后其实还没有谁调用过谁，回家的路也还不存在。`control` 的值是 0、`mode` 的值是 thread，它俩说的是处理器此刻站在哪个模式和哪一档特权上，换班实验咱们留在 [Thread 与 Handler 那一页](./07-thread-and-handler)做，那一页讲的就是两种操作模式怎么靠异常换班。`primask`、`basepri`、`faultmask` 这几个是管中断屏蔽的寄存器，复位后的 0 表示什么都不屏蔽，它们的正面出场，要等咱们进到异常与中断那一章。

为什么硬件要抢在所有软件前面把 SP 安顿好？咱们想一想函数调用就明白了：C 编译出来的代码把局部变量放在栈上，函数被调用的时候就得压栈，栈要是没个准地址，第一条指令都活不过一个函数调用。所以合同把这件事从软件手里收走了，复位动作里连取栈顶这一步都替您做好了，您写的 main 还没影儿，栈就已经能用了。

有一处模拟器跟合同不一样的地方，咱们得认下来：R0 到 R12 这一排整齐的 0，是模拟器给的干净开局。合同里写的是复位后这十三个寄存器为未知值，咱们翻 TakeReset 伪代码，里面那行 for 循环写的就是未知值条文的原文<RefLink id="1" />，真芯片上电时它们装的是随机残值。所以谁也不能在启动代码里赌寄存器的初值，要用的时候就得现装。等咱们读到[处理器本体的汇编那一篇里逐行读启动文件的那一页](../03-assembly/06-read-the-startup-file)，会看到启动代码现装现用的写法。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读寄存器的读数就行）。
要观察什么：复位刚落地的瞬间，咱们读 R0 到 R12 这十三个寄存器的读数。
预期现象：咱们读回来的数应当每次上电都不一样，因为手册把这十三个寄存器的复位值写成未知值。
手册依据：ARMv7-M 架构手册（ARM DDI 0403E.e）B1.5.5 节 TakeReset() 伪代码的 for 循环，里面写的就是 R[i] = bits(32) UNKNOWN。
记录：待填的模板，咱们还没在开发板上验证过。
:::

咱们对到这里，这一页的任务就办完了。快照里的名单还没认全，十六个带编号的寄存器谁干什么、xPSR 和 CONTROL 这些特殊寄存器住在哪，[下一页](./03-single-step)咱们让寄存器动起来看脾气，名单的正式抄写归[寄存器名单那一页](./04-register-roster)，那一页连 MSP 与 PSP 两个栈指针都给咱们认全。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="B1.5.5 Reset behavior, TakeReset() 伪代码"
    quotes="SP_main = MemA_with_priv[vectortable, 4, AccType_VECTABLE] AND 0xFFFFFFFC || LR = 0xFFFFFFFF<31:0>; /* preset to an illegal exception return value */ || tmp = MemA_with_priv[vectortable+4, 4, AccType_VECTABLE]; BranchTo(tmp AND 0xFFFFFFFE<31:0>) || for i = 0 to 12, R[i] = bits(32) UNKNOWN"
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="B1.5.3 The vector table"
    quotes="The vector table contains the initialization value for the stack pointer, and the entry point addresses of each exception handler. || Word offset 0: SP_main. This is the reset value of the Main stack pointer."
  />
</ReferenceCard>
