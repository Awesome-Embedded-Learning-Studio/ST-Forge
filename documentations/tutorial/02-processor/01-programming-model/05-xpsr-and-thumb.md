---
title: xPSR 与 Thumb 位：一个字里住着三个寄存器
description: 单步表里 xpsr 列动过的那个 32 位的字，怎么住下了 APSR、IPSR、EPSR 三个视图，N、Z、C、V 每一面旗各管什么，0x080001d5 末位的那个 1 标记的是什么指令集，咱们逐位把数对上。
chapter: 2
order: 5
tags:
  - blue-pill
  - cortex-m3
difficulty: beginner
---

# xPSR 与 Thumb 位：一个字里住着三个寄存器

上一页[寄存器名单与两个栈指针](./04-register-roster)把十六个寄存器的名单抄全了，讲那一小撮特殊寄存器的时候留下的问题就一个，单步表的 xpsr 列，为什么一会儿是 `0x01000000`、一会儿是 `0x81000000`？单步表那一页给全的数还有 `0x61000000`，那是咱们看着 `cmp r2, #8` 做完 8 减 8 那一步读到的。这一页咱们把那个 32 位的字一位一位地看过去，顺手把黄金模板那一章埋下的问题也兑现了，向量表第二个词 `0x080001d5` 末位的那个 1，标记的到底是什么。

## 一个 32 位的字，三个视图共用它

咱们从架构怎么安顿状态位看起。ARMv7-M 架构手册（文档编号 ARM DDI 0403E.e）在 B1.4.2 节写明了，程序状态寄存器 PSR 是一个 32 位的寄存器，里面装下了三个子寄存器，xPSR 是它们的统称<RefLink id="1" preview="ARM DDI 0403E.e, B1.4.2 The special-purpose Program Status Registers, xPSR" />。三个视图各有各的辖区：

| 视图 | 全名 | 装什么 | 在字里的位置 |
| --- | --- | --- | --- |
| APSR | 应用程序状态寄存器 | N Z C V 四个标志，外加一个用得少的 Q | bit31 到 bit28，Q 在 bit27 |
| IPSR | 中断程序状态寄存器 | 当前异常号，Thread 模式里是 0 | bit8 到 bit0 |
| EPSR | 执行程序状态寄存器 | T 位和 IT 块进度 | bit24，IT 进度在 bit26、25 与 bit15 到 bit10 |

ST 的编程手册 PM0056 在 2.1.3 节给了同一张位图，还把三个视图能合读合写的组合列成了表，咱们用 mrs、msr 的时候报名字就行，读整个字的时候报名 PSR，只碰标志位的时候报名 APSR<RefLink id="2" preview="PM0056 Rev 7, 2.1.3 节，Figure 4 与 Table 3：PSR 及其组合" />。咱们把三个视图在同一条字上的占位画了出来：

```mermaid
flowchart TB
    subgraph X["32 位的 xPSR"]
        direction LR
        A["bit31..27<br/>APSR：N Z C V Q"]
        B["bit26..25 与 bit15..10<br/>EPSR：ICI/IT 进度"]
        T["bit24<br/>EPSR：T 位"]
        I["bit8..0<br/>IPSR：异常号"]
    end
    A -- "条件指令读它" --> C["cmp、条件跳转、IT 块"]
    T -- "标记 Thumb 状态" --> D["恒为 1，清成 0 会触发异常"]
    I -- "报当前异常号" --> E["Thread 模式里读出 0"]
```

视图是分开的，不过位住在同一条字上。接下来咱们把单步表里的数一代入，位就能一个个对上号了。

### N、Z、C、V，四个标志逐位对数

咱们拿第 4 步的 `0x81000000` 来看，它的高半块 `0x80000000` 住在 bit31，也就是 N（negative、负数标志）的位上，剩下的 `0x01000000` 是 EPSR 的 T 位。第 4 步的 `subs r3, r1, r0` 算的是 3 减 5，减出来的负 2 落进了 r3，所以 N 举了旗。PM0056 给 N 的定义是操作结果为负或小于时置 1<RefLink id="2" preview="PM0056 Rev 7, 2.1.3 节，Table 4：bit 31 N flag" />，跟咱们看到的数正好吻合。

咱们接着看第 5 步的 `0x61000000`，它是 `0x40000000` 加上 `0x20000000` 再加上 T 的组合，bit30 的 Z（zero、零标志）在结果为零的时候置 1，bit29 的 C（carry、进位标志）在减法里表示的是没有借位<RefLink id="2" preview="PM0056 Rev 7, 2.1.3 节，Table 4：bit 30 Z 与 bit 29 C" />。第 5 步的 `cmp r2, #8` 做的是 8 减 8，所以结果既为零也没有借位，Z 和 C 两位就一起举了旗。

bit28 的 V（overflow、溢出标志）管的是有符号溢出，结果超出了 32 位有符号数装得下的范围时它才置 1。咱们的单步表里数都小，咱们没见它举过一次旗，不过它不在场的时候条件码 lt、ge 这类的有符号判断照样要读 N 和 V 的组合，手册把每种条件对应哪几位的关系列成了表<RefLink id="3" preview="ARM DDI 0403E.e, A7.3 Conditional execution：GE 即 N == V" />。bit27 的 Q（粘滞饱和标志）是 SSAT、USAT 这类饱和指令的记号，做信号处理的场合才见得着它，咱们这门课把它略过，知道它的位置就行。

咱们再回头看第 6 步 r6 里的 `0x60000000`，它是 `mrs r6, apsr` 读回来的，读到的是 Z 和 C 两位，咱们在 r6 里见不到 T。其中的原因手册里写得直白，mrs 报的名字是 apsr 的时候，读的只是 APSR 这个视图，EPSR 的位不跟着出来<RefLink id="1" preview="ARM DDI 0403E.e, B1.4.2：软件可用 MRS/MSR 访问整个 PSR 或任一子寄存器" />。mrs 读到的就这么多，剩下的位它不带。r6 里装的，就是标志位当普通的数据搬的样子。

标志位是条件指令的地基。cmp 之后的相等不相等、ite 之后的执行不执行、条件跳转跳不跳，读的全是这几位的状态。咱们写 C 的时候从来不直接碰它们，编译器替咱们安排好了，不过读反汇编的时候它们是高频词，认不全就少了一半信息。

### IPSR：处理器正在哪一层干活

IPSR 装的是异常号，占的是 bit8 到 bit0 的位置。PM0056 的表把号码本列全了，Thread 模式里读出的是 0，进了异常读到的就是异常号，HardFault 的编号是 3，SysTick 的编号是 15，外设中断的号从 16 起排<RefLink id="2" preview="PM0056 Rev 7, 2.1.3 节，Table 5：IPSR bit definitions" />。有些驱动函数在 Thread 和 Handler 两个场合是共用的，咱们想知道此刻是不是在处理中断，标准的问法就是 `mrs r0, ipsr` 读一下。还有一条边界咱们记下了，IPSR 是只读的，msr 往它写的动作，处理器就直接忽略了<RefLink id="2" preview="PM0056 Rev 7, 2.1.3 节，Table 3 脚注：处理器忽略对 IPSR 位的写" />。真进了 Handler 模式去读它会读到什么，咱们在[Thread 与 Handler 那一页](./07-thread-and-handler)里，拿 SysTick 中断的真身试一回，咱们到那儿就能读出它的号了。

### EPSR：读不出也写不进的 T 位

EPSR 的 T 位住在 bit24，它标记的是处理器按哪套指令集解码，下一节咱们正面讲它。IT 进度的那几位也归它管，IT 块执行到了第几条、各条是真执行还是被跳过，架构上记的是 bit26、25 和 bit15 到 bit10，异常打断的时候它们随着 xPSR 一起被压进了栈，回来之后咱们接着数<RefLink id="1" preview="ARM DDI 0403E.e, B1.4.2 The EPSR：ICI/IT 字段" />。这几位的门道归下一页的[IT 块](./06-it-block)，咱们到那儿再逐条看。

EPSR 有个跟另外两个视图都不一样的脾气，咱们得专门认一下，用 mrs 直接读 EPSR 的话，读到的恒为零，用 msr 写它的话，咱们写了也是白写<RefLink id="2" preview="PM0056 Rev 7, 2.1.3 节，Table 3 脚注：读 EPSR 恒得零、写被忽略" />。它的真身不是给咱们随手看的，唯一能捞到的地方是异常栈，进异常时硬件把 xPSR 压进了栈，故障处理函数从栈上把 EPSR 读了出来，就能知道出事的指令当时执行到了哪儿。

模拟器的一处脾气咱们试过才知道，micro-forge 快照里的 xpsr 字段只带标志位和 T 位，IPSR 的几位没有建模，所以单步表里看到的每个数，高位都是标志、低位永远是干净的 0。仪器册子该添一行了：IPSR 未建模。这本册子记的是模拟器和真芯片对不上的行为，名字和头一行记录是[流水线一章讲读 PC 的那一页](../02-pipeline/02-pc-plus-four)起的。咱们到了[Thread 与 Handler 那一页](./07-thread-and-handler)还会真读一把 IPSR，把它给的答案跟 PM0056 的号码表再对个数。

## 0x080001d5 的末位 1：这颗内核只说 Thumb-2

标志位对完了，xpsr 高位里那个从头到尾都是 1 的 T 位，咱们现在正面兑现黄金模板那一章留下的问题。向量表第二个词是 Reset_Handler 的地址或上 1，单步表里 work 的指针是 `0x08000067`，blx 之后的 LR 是 `0x08000065`，末位的 1 反复露面，它到底标记着什么？

它标记的是指令集。ARM 家的历史上并排有两种指令集，咱们把老的新的都认一眼，老的 ARM 指令集 32 位定长，晚出的 Thumb 16 位起家，图的是省空间。内核执行到某个地址的时候，得知道自己按的是哪一套解码，约定的办法是看地址的 bit0，末位是 1 的按 Thumb 解码，末位是 0 的走的是 ARM 解码。地址本身从来都是偶数对齐的，多出来的这个 1 是个随行的标签。

Cortex-M3 把这道选择题取消了。手册里写明了，M 系列支持的指令集只有 Thumb，处理器要执行指令的话 T 位就得是 1<RefLink id="1" preview="ARM DDI 0403E.e, B1.4.2 The EPSR 的 Note：M profile 只支持 Thumb" />。它实现的是 Thumb 的扩充版 Thumb-2，ARM 指令态是压根没有的，上电就站在了 Thumb 里，EPSR 的 T 位恒为 1，把它关掉的办法也没有。复位的时候硬件就做完了这一步，T 位的值取的是复位向量也就是向量表第二个词的 bit0，复位向量的末位是 0 的话，芯片就直接进了 HardFault<RefLink id="1" preview="ARM DDI 0403E.e, B1.4.2：复位把 T 位置成复位向量的 bit0，为 0 则进 HardFault" />。所以凡是往 PC 里装地址的场合，咱们都得让末位带上 1，免得内核误会了，向量表项、函数指针、调用指令写进 LR 的返回地址，全都是要带 1 的地方。硬件自己装 PC 的时候会把末位剥掉，开机快照里 PC 是干净的 `0x080001d4`，剥下来的 1 置进了 T 位，留给下一次的跳转用。

咱们在自己的固件里验一遍。单步表那一页编出的 tour.elf，它的向量表第二词咱们现在按小端读回来：

```console
$ arm-none-eabi-objdump -s -j .isr_vector tour.elf

tour.elf:     file format elf32-littlearm

Contents of section .isr_vector:
 8000000 00500020 41000008 00000000 00000000  .P. A...........
 8000010 00000000 00000000 00000000 00000000  ................
 8000020 00000000 00000000 00000000 00000000  ................
 8000030 00000000 00000000 00000000 00000000  ................
```

咱们把表里的第二个词 `41000008` 按小端读一下，读出的数是 `0x08000041`，Reset_Handler 的住址是 `0x08000040`，末位的 1 是源码里 `.thumb_func` 标注了之后、汇编器自动补上的。

C 程序员不用操心末位的事，工具链全包了。咱们写一小段 C 验证一下，用的是函数指针数组，存的是 SysTick_Handler 的地址。

```c
typedef void (*isr_t)(void);

void SysTick_Handler(void) { }

isr_t table[2] = { SysTick_Handler, 0 };
```

```console
$ arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -Os -c fptr.c -o fptr.o
$ arm-none-eabi-ld -Ttext=0x08000000 -e 0 -o fptr.elf fptr.o
$ arm-none-eabi-objdump -s -j .data fptr.elf

fptr.elf:     file format elf32-littlearm

Contents of section .data:
 8001004 01000008 00000000                    ........
```

表里的头一个词 `01000008` 按小端读回来是 `0x08000001`，SysTick_Handler 的地址是 `0x08000000`，末位的 1 是链接器看它是 Thumb 函数补上的。表项里存的是带指令集标签的地址，C 语言的硬件侧面那一章埋下的函数指针伏笔，到咱们这一页接上了后半截。

::: warning 手拼函数指针，末位别清成 0
咱们要是手工拼一个函数指针、手滑把末位清成了 0 再去调用，真芯片上的下场是 UsageFault，故障状态寄存器里的 INVSTATE 位（bit17）置 1，它的意思是处理器试图执行了一个非法使用 EPSR 的状态，程序当场停在了异常里<RefLink id="2" preview="PM0056 Rev 7, 3.4 节，Usage fault status register：bit 17 INVSTATE" />。手册对这件事的原文是，Armv7-M 里互工作地址的 bit0 必须是 1（互工作 interworking 说的就是 ARM 与 Thumb 两套指令集混着跳，前文末位选解码讲的就是这件事），所有更新 PC 的指令都会把 bit0 忽略掉、只装干净的偶数地址<RefLink id="1" preview="ARM DDI 0403E.e, A4.1.1 Armv7-M and interworking support：bit[0] 必须为 1" />。模拟器在这件事上的检查是松的，咱们自己拼地址的时候别指望它兜底。
:::

还有一个天天见的编译选项咱们顺便认清，黄金模板的 CMakeLists 从第一天起就带着 `-mthumb`，它说的就是按 Thumb 编码生成指令，现在咱们知道它选的是什么了。

Thumb-2 又是什么？它给 16 位的 Thumb 加上了 32 位编码，两种长度是混着编的，单步表里 PC 一步走 2 字节、一步走 4 字节的样子，就是咱们在[单步表那一页](./03-single-step)亲眼看的证据。老 ARM 指令集的每条指令都能带条件后缀，Thumb-2 丢掉了这个语法，把条件执行收编成了 IT 块，那正好是下一页的内容，咱们接着往下看。

真板上这些位的样子，咱们还没有亲手看过，记录的模板就留在这儿：

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，接上 ST-Link 之后咱们用调试器看）。
要观察什么：咱们让程序停在 main 的空转处，请调试器把 xPSR 的读数和一个 Thumb 函数指针的值报给咱们。
预期现象：咱们应当看到 xPSR 读出 bit24 为 1 的值、跟模拟器快照里的 `0x01000000` 对得上，函数指针是末位带 1 的奇数地址。
手册依据：PM0056 Rev 7 第 2.1.3 节 Table 6（EPSR 的 bit 24 恒为 1），Armv7-M 架构手册 B1.4.2 节（复位把 T 位置成复位向量的 bit0）。
记录：这行写的是预期，咱们还没在开发板上看过读数。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="Arm Limited"
    title="Armv7-M Architecture Reference Manual"
    publisher="Arm"
    year="2014"
    chapter="B1.4.2 The special-purpose Program Status Registers, xPSR；A4.1.1 Armv7-M and interworking support；A7.3 Conditional execution"
    quotes="The Program Status Register (PSR) is a 32-bit register that comprises three subregisters: APSR, IPSR, EPSR. || The M profile supports only the Thumb instruction set, and therefore the processor can execute instructions only if the T bit is set to 1. || A reset sets the T bit to the value of bit[0] of the reset vector. || The value of address bit[0] must be 1 in interworking instructions, otherwise a fault will occur."
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="2.1.3 Core registers（Table 3 到 Table 6）；3.4 用法故障状态寄存器"
    quotes="Reads of the EPSR bits return zero, and the processor ignores writes to these bits. || Bit 17 INVSTATE: Invalid state usage fault. || Bits 8:0 ISR_NUMBER: 0 Thread mode, 3 Hard fault, 15 SysTick."
  />
</ReferenceCard>
