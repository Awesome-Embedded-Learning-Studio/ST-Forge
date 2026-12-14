---
title: 跳转的代价：作废重取，补队的 P 拍
description: 跳转把流水线里取好的指令作废、从目标重新补队，TRM 给分支记的 1+P 是怎么来的，IT 块省的到底是哪几拍，M3 拿什么顶替分支预测，以及模拟器为什么数不出周期。
chapter: 2
order: 3
tags:
  - blue-pill
  - cortex-m3
difficulty: intermediate
---

# 跳转的代价：作废重取，补队的 P 拍

[上一页](./02-pc-plus-four)咱们把读 PC 多出来的那个 4 交代完了，谜底是取指抢在执行前头：指令站上执行工位的时候，后头的指令早取进来了。不过那幅图景画的还是队伍顺水的时候，地址一步步往前走，取指工位取回来的每一条都用得上。这一页咱们把顺水改成改道，看看跳转兑现的那一刻，队伍怎么办。您读完这一页，应当能答上来四件事：跳转要罚咱们几拍，罚掉的拍数花在了哪里，IT 块（把相邻几条指令打包成条件执行的机制）省的到底是哪几拍，还有这颗内核没有从历史里学的分支预测，它拿什么顶替。

拍数的口径咱们得跟您交代清楚。这一页说的周期数，咱们一律按 TRM 的口径算。TRM 就是 Cortex-M3 的技术参考手册（编号 ARM DDI 0337E），咱们在页尾的引文卡里放它的原文。[流水线那页](./01-three-stage-pipeline)咱们就真跑验证过，模拟器在这一层是没有建模的。所以这一页的对证方式是两头分工：手册那边给周期，模拟器这边给的是步数，两边对不上的时候，正好把模拟器的边界看得清清楚楚。

## 跳转一兑现，取好的队伍就作废

顺序取着的指令突然要换地方，前面取好的、译到一半的怎么办？咱们只好作废。TRM 把这件事记在指令时序表的注释里，它说分支跳了，流水线里的队伍就得作废重装，咱们行话里管这件事叫 pipeline reload，说的就是跳转后面的取指和译码全部推倒重来，处理器从跳转的目标地址把队伍重新装满<RefLink id="1" preview="Cortex-M3 r1p1 TRM, ARM DDI 0337E, Table 18-1 note a" />。TRM 给分支本身记的数是 1+P，那个 1 是分支指令自己执行的一拍，P 就是补队的拍数。咱们把作废的规模画成图：

```mermaid
flowchart TD
    A["取指工位：下一条刚取回来"] -->|跳转兑现时作废| X["白取了"]
    B["译码工位：下下条译到一半"] -->|跳转兑现时作废| X
    C["执行工位：跳转在这里兑现"] --> D["从目标地址重新取指"]
    D --> E["补队 P 拍，队伍重新装满"]
```

罚下的 P 到底是几拍？TRM 按目标装在哪里分了档，咱们把时序表注释里的口径原样搬成一张表：

| 分支的样子 | TRM 的周期数 |
| --- | --- |
| 条件分支没跳 | 1 拍，跟普通指令一样 |
| 跳了，目标由立即数算出（b、bl、b&lt;cond&gt;） | 2 拍：1 拍执行加 1 拍补队 |
| 跳了，目标装在寄存器里（bx、blx） | 3 拍：1 拍执行加 2 拍补队 |

寄存器目标的档位为什么更高？咱们想它的道理就想明白了：立即数目标在译码那一拍就算得出来，译码工位当场就能把目标地址送上总线。寄存器目标却得等执行工位把寄存器的值拿到手才能上总线，队伍空等的时间自然更长。

时序表的注释里还有两句小字，咱们也念一念。一句说的是跳转的目标要是没对齐的 32 位指令，补队的路就得更长，访问慢的内存也是一样。另一句说的是跳转还会顺手往代码总线上发一个提示（branch hint），跑得慢的内存系统可以拿这个提示提前把目标装上，罚的拍数能减一些，但减得再狠也比表里给的少不了<RefLink id="1" />。

::: details 实验记录（待补）
验证层：真板（咱们手里的开发板，用调试器读 DWT 的周期计数器读数就行）。
要观察什么：咱们编一小段循环，分别数顺序执行一千次和带一千次跳转一千次各花的周期，再跟 TRM 时序表里的 1、2、3 拍对。
预期现象：咱们数出来的带跳转循环应当每圈多出 1 到 2 拍，具体多几拍要看目标装的是立即数还是寄存器。
手册依据：Cortex-M3 r1p1 TRM（ARM DDI 0337E）的 Table 18-1 注释 a，分支记的是 1+P，立即数目标给的是 2 拍、寄存器目标给的是 3 拍。
记录：待填的模板，咱们还没在开发板上验证过。
:::

## 条件分支不跳就不罚，IT 块省的就是这几拍

表里最便宜的一行值得咱们单独看。条件分支没跳的时候是 1 拍，它跟普通指令的花费一样，咱们管它叫零冲刷。编程模型那一章咱们见过没执行的 movne 照样占着流水位置、PC 照样往前走，现在它的代价为什么是零就说得清了：条件失败的指令只是不把结果交给寄存器，队伍的节奏一点没断，咱们谁也不用作废重来。

IT 块省下的，就是跳转要罚的这几拍 P。TRM 给 IT 指令记的数还有更宽的一档，它在注释 d 里写了 IT 指令可以被折叠（fold），折叠的意思是它连一拍都不占<RefLink id="1" preview="Cortex-M3 r1p1 TRM, Table 18-1 note d: IT instructions can be folded" />。数它的部件住在内核自带的调试部件 DWT 里，寄存器的名字叫 DWT_FOLDCNT，TRM 写明它数的是被折叠的指令，一条不占周期的指令计一次<RefLink id="2" preview="Cortex-M3 r1p1 TRM, DWT Fold Count Register, 0xE0001018, page 11-22" />。它跟真板上测周期要用的周期计数器是同一个 DWT 里的两件东西。IT 块本身的玩法，编程模型那一章有一整页在等您。拿几条指令的小分支换成 IT 块，省下的就是这一两拍 P，分支越短的话、走得越勤的话，咱们这笔替换就越合算。这是笔者把手册的数字摆在一起之后的判断，手册倒是没把它写成建议。

## 没有从历史里学的预测，有两样写死的机关

那 M3 有分支预测吗？大核（Cortex-A 这类跑操作系统的性能核）身上带历史表、越用越准的预测器，咱们在 TRM 里从头到尾找不到。它给这颗内核配的是两样写死的机关，咱们挨个看。

头一样咱们叫它分支目标前送。TRM 在取指单元一节写明了：PC 加立即数算目标的跳转，还有拿 LR 当目标的 bx lr，地址不等到执行工位，提前至少一拍就送上总线了，短函数的返回因此占了便宜<RefLink id="3" preview="Cortex-M3 r1p1 TRM, 1.5 Prefetch Unit, 1.6 Branch target forwarding" />。这跟上一页讲的取指抢跑是同一个思路，只不过这一回抢跑的是跳转自己。

另一样是条件分支的固定投机。TRM 的说法是，条件分支的地址按会跳的样子提前送出去、占掉一个取指槽，条件的结果从执行工位送回来再验收，猜错了就把取指队列冲掉，多付一拍的停顿，好在有三词深的取指队列垫着底<RefLink id="3" />。您注意它跟大核预测器的分别：大核那套是从历史里学出来的，同样的分支第二次走就学乖了。M3 的猜法是写死的，它永远按会跳的样子猜，什么也学不会。

```mermaid
flowchart LR
    D["译码工位认出条件分支"] --> S["按会跳猜：目标地址提前上总线<br/>占一个取指槽"]
    S --> W["执行工位验条件"]
    W -- 猜对了 --> OK["队伍照常走"]
    W -- 猜错了 --> FL["冲掉取指队列<br/>多付一拍停顿"]
```

## 模拟器数得出周期吗？咱们真跑对证

这套拍数模拟器能不能替咱们数？咱们拿真跑来回答。头一段用的还是[流水线那页](./01-three-stage-pipeline)判宽那会儿编的 walk.elf，咱们让它跑九步、停在 b work 之前，九条指令全是顺序走的、零跳转。第二段咱们编一个三指令的小圈，一圈是两条运算加一条跳回自己的 b，向量表和链接脚本用的还是老一套，咱们只贴新货色：

```console
$ arm-none-eabi-as -mcpu=cortex-m3 -mthumb -o brloop.o brloop.s
$ arm-none-eabi-ld -T f103.ld -o brloop.elf brloop.o
$ arm-none-eabi-objdump -d brloop.elf

brloop.elf:     file format elf32-littlearm

Disassembly of section .text:

08000008 <Reset_Handler>:
 8000008:	2001      	movs	r0, #1
 800000a:	3001      	adds	r0, #1
 800000c:	e7fc      	b.n	8000008 <Reset_Handler>
```

然后咱们各跑各的，看快照里的 cycles：

```console
$ /home/charliechen/micro-forge/build/micro-forge run walk.elf \
    --max-steps 9 --snapshot-json walk_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → walk_snap.json
$ jq '{pc: .cpu.pc, cycles: .run.cycles}' walk_snap.json
{
  "pc": "0x0800001e",
  "cycles": 9
}
$ /home/charliechen/micro-forge/build/micro-forge run brloop.elf \
    --max-steps 3000 --snapshot-json brloop_snap.json
[micro-forge] state=Running stop=MaxSteps
[micro-forge] snapshot → brloop_snap.json
$ jq '{pc: .cpu.pc, cycles: .run.cycles}' brloop_snap.json
{
  "pc": "0x08000008",
  "cycles": 3000
}
```

九条顺序指令的 cycles 是 9，这个数咱们看着挺正常。三千条带一千次跳转的指令，cycles 给的还是 3000，一条指令记的就是一拍，一千次的跳转它也没多收一拍。咱们拿 TRM 的表来手算第二段：movs 要花一拍，adds 也是一拍的事，跳了的 b 咱们记它两拍，每圈的花费是四拍，一千圈下来咱们就得付 4000 拍。模拟器给的 3000 恰好等于指令的条数，所以它数出来的其实是步数，周期它是压根没数的。异常入栈这类真芯片上要好些拍的活，到了它这儿也只记一拍。所以这一页所有的周期数都是 TRM 口径，模拟器在这一层是盲的，这个边界咱们是拿真跑认下来的，咱们当场就把它记进了上一页起的仪器册子，记的就是咱们给模拟器和真芯片对不上的行为，这个名字咱们后面一直用。还有一条后话：内存映射那一章（在后面才讲到）咱们跑黄金模板那五十万步的时候，快照里的 cycles 恰好也是五十万，到那时您也会认出来，那数出来的同样是步数。

真板上的代价还要更高一层。TRM 的表是零等待的理想口径，F103 的 Flash 不是这个待遇，RM0008 写明了 SYSCLK 过了 24 MHz 读 Flash 就要插等待拍，过了 48 MHz 还要插两拍<RefLink id="4" preview="RM0008 Rev 21, 3.3.3 Embedded Flash memory" />。跳转补队一趟一趟地过 Flash，罚下的拍数比表里只多不少，这笔开销咱们在内存系统那一章的[等待周期页](../../03-memory/03-memory-physics/02-wait-states)里已经算过了。

队伍作废重取的机制到这就齐了。跳转还给咱们留了一样东西没收尾：bx、blx 这类跳转把目标写进 PC，bl 还把返回地址写进 LR，而 LR 的末位总是带着一个 1。那个 1 是谁写上去的、为什么必须带着，就是下一页[LR 的末位与写缓冲](./04-lr-and-write-buffer)要接的问题。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="Table 18-1 Instruction timings, notes a and d"
    quotes="Branches take one cycle for instruction and then pipeline reload for target instruction. Non-taken branches are 1 cycle total. || Taken branches with an immediate are normally 1 cycle of pipeline reload (2 cycles total). Taken branches with register operand are normally 2 cycles of pipeline reload (3 cycles total). Pipeline reload is longer when branching to unaligned 32-bit instructions in addition to accesses to slower memory. A branch hint is emitted to the code bus that permits a slower system to pre-load. This can reduce the branch target penalty for slower memory, but never less than shown here. || IT instructions can be folded."
  />
  <ReferenceItem
    id="2"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="DWT Fold Count Register, 0xE0001018, page 11-22"
    quotes="Use the DWT Fold Count Register to count the total number of folded instructions. This counts 1 for each instruction that takes 0 cycles."
  />
  <ReferenceItem
    id="3"
    author="Arm Limited"
    title="Cortex-M3 Technical Reference Manual r1p1, ARM DDI 0337E"
    publisher="Arm"
    year="2006"
    chapter="1.5 Prefetch Unit, 1.6 Branch target forwarding"
    quotes="Fetch instructions in advance and forward PC relative branch instructions. Fetches are speculative in the case of conditional branches || In the case of conditionally executed branches, the address is speculatively presented (consuming a fetch slot on the bus), and the forwarded result determines if the branch path flushes the fetch queue or is preserved. || Short subroutine returns are optimized to take advantage of the forwarding behavior in the case of BX LR. || Branch forwarding loses a fetch opportunity if speculated on a conditional opcode, but is mitigated by a three-entry fetch queue ... The additional penalty is a cycle of pipeline stalling."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx, and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="3.3.3 Embedded Flash memory"
    quotes="The wait states represent the ratio of the SYSCLK (system clock) period to the Flash memory access time: - 0 wait states, if 0 < SYSCLK &#8804; 24 MHz - 1 wait state, if 24 MHz < SYSCLK &#8804; 48 MHz - 2 wait states, if 48 MHz < SYSCLK &#8804; 72 MHz"
  />
</ReferenceCard>
