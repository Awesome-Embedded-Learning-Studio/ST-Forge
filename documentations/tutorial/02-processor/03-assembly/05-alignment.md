---
title: 地址对齐：四字节是本分
description: 错了半格的地址去访存，会出什么事、谁在拦、拦不住的又归谁管。咱们亲手错一次对齐，拿模拟器拍快照，把单条访存网开一面的口径和多寄存器访存没商量的下场都看一遍。
chapter: 2
order: 5
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# 地址对齐：四字节是本分

[上一页](./04-calling-convention)把分工的座次读完了，借来的 r4 也还了回去。这一页咱们管一件访存前的小事：字访问要落在四的倍数的地址上，半字访问要落在二的倍数的地址上，咱们把这个要求叫对齐。您在[指令地图那一页](./01-instruction-map)认过的 ldr 和 str，发的地址要是错开了半格，处理器会怎么办、谁提前替咱们把地址排齐、模拟器能不能验出违反的下场，咱们在这页逐个看。内存系统一站已经从总线那头铺过外部现象了，[SRAM 那一页](../../03-memory/03-memory-physics/04-sram)记着错对齐的访问会被转成几趟对齐传输，这一页咱们把错对齐的访问站在指令这一头再跑一遍。

## 谁在守着对齐

头一道关卡离咱们最近，把守的是编译器。C 的自然对齐咱们在 C 语言那一章验过，GPIO_TypeDef 的七个成员一格四字节严丝合缝，编译器给每个变量挑的地址天生就落在格子上，咱们写 C 想错对齐都难。

第二道关卡把守的是链接器。段的起始地址由它来排布，咱们拿黄金模板的 ELF 看一眼段头，就知道它排得齐不齐了：

```console
$ arm-none-eabi-objdump -h /home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf | head -12
/home/charliechen/ST-Forge/project/0_template/build/STM32F1.elf:     file format elf32-littlearm

Sections:
Idx Name          Size      VMA       LMA       File off  Algn
  0 .isr_vector   0000010c  08000000  08000000  00001000  2**0
                  CONTENTS, ALLOC, LOAD, READONLY, DATA
  1 .text         00000ab8  0800010c  0800010c  0000110c  2**2
                  CONTENTS, ALLOC, LOAD, READONLY, CODE
  2 .data         0000000c  20000000  08000bc4  00002000  2**2
                  CONTENTS, ALLOC, LOAD, DATA
  3 .bss          00000004  2000000c  08000bd0  0000200c  2**2
```

Algn 一列的 2\*\*2 说的就是四字节对齐，咱们把 .text、.data、.bss 三行的 Algn 逐行念出来，全是齐的。变量坐在各自的位子上，段头也排齐了，所以平时咱们感觉不到对齐这回事。那要是咱们亲手违反一次呢，这正是这一页要亲手做的事。

## 亲手错一次：单条访存网开一面

咱们写一段程序，把两个花样词存进对齐的地址，然后故意给基址加了一，拿错对齐的地址去做一次 ldr、一次 ldm。源码咱们存在 align.s：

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
    ldr  r0, =0x20000100
    ldr  r1, =0xAABBCCDD
    str  r1, [r0]              /* [0x20000100] = 0xAABBCCDD */
    ldr  r1, =0x11223344
    str  r1, [r0, #4]          /* [0x20000104] = 0x11223344 */
    adds r0, #1                /* r0 = 0x20000101: deliberately misaligned */
    ldr  r2, [r0]              /* misaligned single word load */
    ldm  r0, {r5, r6}          /* misaligned multi-register load */
    movs r4, #0x5a             /* mark: reached here without a fault */
park:
    b    park
```

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o align.o align.s
$ arm-none-eabi-ld -T f103.ld -o align.elf align.o
$ /home/charliechen/micro-forge/build/micro-forge run align.elf \
    --max-steps 20 --snapshot-json align_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → align_snap.json
$ jq '.cpu | {mode, pc, r0: .regs.r0, r2: .regs.r2, r5: .regs.r5, r6: .regs.r6,
       r4: .regs.r4}' align_snap.json
{
  "mode": "thread",
  "pc": "0x0800001c",
  "r0": "0x20000101",
  "r2": "0x44aabbcc",
  "r5": "0x44aabbcc",
  "r6": "0x00112233",
  "r4": "0x0000005a"
}
```

结果咱们分两半读。头一半是单条的 ldr。r2 读回来的 0x44aabbcc 值得咱们对一遍数：内存里 0x20000100 住的是 0xAABBCCDD、0x20000104 住的是 0x11223344，都是小端摆放的，咱们从 0x20000101 起读四个字节，CC BB AA 44 拼出来的正是 0x44aabbcc。模拟器把它原样算对了，这个结果跟真芯片的口径一致，单条访存的路上 Cortex-M3 确实给咱们网开一面。ST 给 Cortex-M3 出的编程手册 PM0056，地址对齐一节列了支持非对齐访问的名单，LDR、LDRT、LDRH、LDRHT、LDRSH、LDRSHT、STR、STRT、STRH、STRHT 这些单条的加载与存储都在名单上，其余的加载存储指令做了非对齐访问就进 UsageFault，也就是编程模型那一章照过面的用法错误异常<RefLink id="1" preview="PM0056, 3.3.5 Address alignment" />。

网开一面是有代价的，咱们把代价花在哪看清。Cortex-M3 技术参考手册的 14.5.1 节说得直白，非对齐的数据访问会被转成两趟或三趟对齐的传输，转几趟取决于访问的大小和错开的量，后面的访问要等它做完才能走<RefLink id="2" preview="Cortex-M3 r1p1 TRM, 14.5.1 Unaligned accesses" />。内存和总线之间的路按对齐的词铺，一趟搬的是一个对齐的词，访问落在了格子上，咱们一趟就把它走完，出了格子的访问就得折成几趟。对齐为什么值得守，来由就在这里：守着它的访问趟趟直达，破了格的访问要多花几拍。

名单咱们还要念全，例外的几条咱们也得记下。独占访问的 ldrex、strex 必须落在对齐的地址上，Armv7-M 架构手册的对齐一节把它们列进了永远出对齐错的那一组<RefLink id="3" preview="Armv7-M 架构手册, A3.2.1 Alignment behavior" />。位带别名区的访问也别错对齐，位带的正题在[内存映射那一章](../../03-memory/01-memory-map/04-bit-band)，咱们在那里专门翻过它。外设区咱们还要再严一档来看，Armv7-M 手册在同一个注记里写了，Device 与 Strongly-ordered 类型的内存必须天然对齐，连单条的非对齐都不给<RefLink id="3" />。咱们往 0x40000000 起步的外设地址去的时候，就得按对齐的窗口去敲。

## 轮到 ldm 就没有商量

再看快照的后一半。多寄存器的 ldm 拿着同一个错对齐地址跑了过去，r5 拿到了 0x44aabbcc，r6 拿到了 0x00112233，r4 的 0x5a 证明执行一路走到了 park，模拟器在这件事上对咱们不发一言。真芯片上可不是咱们看到的这样，PM0056 写明其余的加载存储指令做了非对齐访问就产生 UsageFault，ldm、stm、push、pop 都在这组被拦的指令里<RefLink id="1" />。也就是说这一类问题咱们在模拟器上验不出来，它的证据要等真板接上以后，咱们拿 UsageFault 的现场来对。[流水线那一章的仪器册子](../02-pipeline/02-pc-plus-four)正好添一行：错对齐的多寄存器访存，模拟器不罚咱们的程序，咱们上真板才见分晓。

出了错的时候，现场会给咱们留线索。UsageFault 状态寄存器里的 UNALIGNED 位（第 24 位）会被硬件置 1，它告诉咱们刚发生了一次非对齐的访存<RefLink id="4" preview="PM0056, 4.4.10 Configurable fault status register (SCB_CFSR)" />。多寄存器指令的非对齐不问开关、直接出错，UNALIGNED 位也照样给咱们立起来，咱们排查的时候把它当第一证人。

## 一个开发期的开关：UNALIGN_TRP

单条访存的网开一面平时是方便，开发期却可能帮倒忙：一个错对齐的指针访问平时能跑，只是慢了几拍，问题就这么藏住了。内核给咱们留了一个专门治它的开关。开关住的寄存器叫 CCR，它的全名 Configuration and Control Register 咱们也顺手记下，地址在 0xE000ED14，它的第 3 位叫 UNALIGN_TRP，咱们把它写成 1 之后，任何非对齐的半字与字访问都产生 UsageFault<RefLink id="5" preview="PM0056, 4.4.7 Configuration and control register (SCB_CCR)" />。多寄存器指令的非对齐不归它管，因为那些指令本来就在永远出错的名单上。

咱们开发期的做法是把 UNALIGN_TRP 打开。藏着的错对齐访问原来慢几拍但没声，打开开关之后当场报错、连地址都带了出来，调试时省的是翻内存窗口的工夫。等代码站稳了，要不要留着它看项目的取舍，它本身不花咱们什么运行代价。

## 错对齐的来路与守法

错对齐最常见的两条来路咱们都见过：把字节缓冲强转成 uint32_t 的指针去读，手工拼地址的时候 +1 手滑。头一种因为 M3 网开了一面，平时能跑、只是慢了点，UNALIGN_TRP 一开它就现了形。守法其实不复杂。写 C 的时候，咱们用定宽类型加自然对齐，编译器把剩下的都管了。写汇编的时候，咱们别手工往基址上凑偏移，要凑就想清楚凑出来的地址还在不在格子上。外设区的访问按对齐的窗口去敲，咱们别错半格。

这一页咱们把错对齐的两条下场都亲手看过了。单条的 ldr 错了格，是网开一面放行了它，答案咱们验过算得对，几拍的工夫从总线那边多花出去。多寄存器的 ldm 错了格，真芯片没给咱们留商量，咱们烧到真板上它当场进 UsageFault，这个验证模拟器替不了。底下的现场等咱们把开发板接上亲手看：

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，接上调试器看异常的现场）。
要观察什么：咱们把 align.s 里的错对齐 ldm 烧进真板跑一遍，等它进了 UsageFault，咱们再读一次 UsageFault 状态寄存器，把 UNALIGNED 位的读数记下来。然后咱们把 CCR 的 UNALIGN_TRP 写成 1，再让平时能跑的错对齐 ldr 跑一遍，看看它还放不放过咱们。
预期现象：错对齐的 ldm 直接进 UsageFault，UNALIGNED 位给的是 1，理由是 PM0056 写的多寄存器非对齐永远出错。UNALIGN_TRP 打开了之后，平时能跑的 ldr 也该被拦下来进 UsageFault。
手册依据：PM0056 3.3.5 的支持名单与 4.4.7 的 UNALIGN_TRP 位定义。
记录：待填的模板，咱们还没在开发板上验证过，跑通了随手填。
:::

单条访存慢几拍的代价，内存系统一站的 [SRAM 那一页](../../03-memory/03-memory-physics/04-sram)留了测拍数的槽位，咱们到那边照着做就行。[下一页](./06-read-the-startup-file)是这一章的收尾，咱们把这几页认熟的那一小把名字带上，去读启动文件里的 Reset_Handler，看看真代码里这些指令是怎么排班的。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="3.3.5"
    quotes="The Cortex-M3 processor supports unaligned access only for the following instructions: LDR, LDRT, LDRH, LDRHT, LDRSH, LDRSHT, STR, STRT, STRH, STRHT || All other load and store instructions generate a usage fault exception if they perform an unaligned access, and therefore their accesses must be address aligned."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="14.5.1 Unaligned accesses"
    quotes="Unaligned data and debug accesses are converted into two or three aligned accesses, depending on the size and alignment of the unaligned access. This stalls any subsequent accesses until the unaligned access has completed."
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual, ARM DDI 0403E.e"
    publisher="Arm"
    year="2018"
    chapter="A3.2.1 Alignment behavior"
    quotes="Non word-aligned LDREX and STREX. || Non word-aligned LDRD, LDMIA, LDMDB, POP, LDC, VLDR, VLDM, and VPOP. || Accesses to Strongly Ordered and Device memory types must always be naturally aligned."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.4.10"
    quotes="Bit 24 UNALIGNED: Unaligned access usage fault || 1: the processor has made an unaligned memory access."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.4.7"
    quotes="Bit 3 UNALIGN_TRP: Enables unaligned access traps || If this bit is set to 1, an unaligned access generates a usage fault || Unaligned LDM, STM, LDRD, and STRD instructions always fault irrespective of whether UNALIGN_TRP is set to 1."
  />
</ReferenceCard>
