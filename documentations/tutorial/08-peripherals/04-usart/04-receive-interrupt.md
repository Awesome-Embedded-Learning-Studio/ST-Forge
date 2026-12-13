---
title: 接收中断与环形缓冲
description: 收到一个字节就进中断要开 RXNEIE 和 NVIC 的哪一位，主循环忙起来的时候字节丢在 RDR 还是移位寄存器里，一个与硬件无关的环形缓冲怎样接住字节、让主循环腾出手再处理。
chapter: 8
order: 4
tags:
  - blue-pill
  - usart
difficulty: intermediate
---

# 接收中断与环形缓冲

上一页的[轮询回显](./03-polling-echo)能跑，但您回头看它取字节的函数，等的就是[收发状态与波特率寄存器](./02-registers)里写过的那句原话 `while (!(USART1->SR & USART_SR_RXNE))`，CPU 卡在那儿死等 RXNE 的变化，别的活儿全停了。问题就来了，只要主循环忙别的去，线上进来的字节就没有人接。咱们这一页要弄清的有三处，怎么让收到的字节自己敲门叫 CPU 进中断，主循环忙别的去之后收进来的字节丢在哪儿，以及一个环形缓冲怎么把到手的字节接住，接住了再留给主循环慢慢处理。

## 让 RXNE 自己来敲门

[收发状态与波特率寄存器](./02-registers)那一页咱们讲过，收进来的字节一落进 RDR，RXNE 就变成 1 了，意思是有数据可以读了。轮询是咱们一遍遍地去看它。中断把方向反了过来，硬件在 RXNE 变 1 的那一刻主动通知 CPU。管这件事的开关在控制寄存器 USART_CR1 的第 5 位 RXNEIE，RM0008 的 27.6.4 节写明了它的用法，您往里写 1 之后，状态寄存器里的 RXNE 一变成 1，USART 中断就来了。您细看原文还会发现它多写了一层，它写的触发条件是 ORE=1 or RXNE=1 这样的，也就是说溢出标志置起来的那一刻同样会触发中断，这正好是咱们待会儿要用的行为<RefLink id="1" preview="RM0008, 27.6.4：RXNEIE 写 1 后，ORE=1 或 RXNE=1 都产生 USART 中断" />。

信使送到 CPU 这一步走的是 [异常与中断那一章](../../04-exceptions/01-exception-model/01-exception-list)讲过的 NVIC（嵌套向量中断控制器，所有外设的中断都从它这里排队进内核）。USART1 的中断号定义在 CMSIS 的芯片头文件里，咱们 grep 给您看：

```bash
grep -n "USART1_IRQn" third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
```

```output
119:  USART1_IRQn                 = 37,     /*!< USART1 global Interrupt                              */
```

37 号中断要放进 NVIC 的中断使能寄存器 ISER。PM0056（Cortex-M3 的编程手册）的 4.3.2 节讲了这组寄存器的脾气，往 SETENA 对应的位写 1 就开放对应的中断，写 0 是不管用的，想关掉得去写另一组清零的寄存器<RefLink id="2" preview="PM0056, 4.3.2：NVIC_ISERx 的 SETENA 位写 1 开放对应中断" />。37 已经超出 31 了，落进 ISER[1] 里的第 5 位，咱们算的时候要减去 32 再移位。串口这边的 RXNEIE 也得打开，咱们在上一页的初始化代码上加两行就够了：

```c
NVIC->ISER[1] = (uint32_t)(1 << (USART1_IRQn - 32)); /* 开放 37 号中断 */
USART1->CR1 = USART_CR1_UE | USART_CR1_TE | USART_CR1_RE | USART_CR1_RXNEIE;
```

那中断来了以后 CPU 跳到哪儿去呢？这个问题的答案在启动文件的向量表里，咱们在[异常与中断那一章](../../04-exceptions/01-exception-model/01-exception-list)已经见过这套接法。RM0008 的 27.4 节的表 196 把 RXNE 和 ORE 列在同一个事件表里，而收发的事件全都接到同一个向量上，正文的原话就是这样<RefLink id="3" preview="RM0008, 27.4 表 196：RXNE 与 ORE 共用中断，事件连到同一个向量" />。向量表里给串口留的名字在启动文件里写好了，咱们 grep 启动文件给您看：

```bash
grep -n "USART1_IRQHandler" third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Source/Templates/gcc/startup_stm32f103xb.s
```

```output
184:  .word USART1_IRQHandler
346:  .weak USART1_IRQHandler
347:  .thumb_set USART1_IRQHandler,Default_Handler
```

`.weak` 的意思是这是个弱定义，您不写它就落到 Default_Handler（一个原地打转的死循环）。咱们在 C 文件里写一个同名的 `void USART1_IRQHandler(void)`，链接器就会把咱们的函数接进向量表，中断来了直接跳进咱们写的函数。这套接法在[写中断处理函数那一页](../../04-exceptions/01-exception-model/06-handler-in-c)已经完整演过一遍了，那儿用的是 SysTick，换名字而已。

## 主循环不在的那一瞬，字节丢在哪

现在咱们来回答第二个问题。轮询版守在循环里的时候，咱们一个字节都不丢。丢的时刻，是主循环去忙别的事、那一帧约 87 微秒里没有人看 RXNE 的时候。87 微秒是咱们算的：115200 波特下一帧十个位（1 个起始位加 8 个数据位加 1 个停止位），拿一帧的十个位除以 115200，得出来的就是约 86.8 微秒。主循环干别的要是超过这个时长，第二个字节就走完了，咱们来细看硬件这边发生了什么。

咱们把接收的路径摆出来看，是两格接力的：线上的一位一位进移位寄存器，收满了整整一帧，才把整帧的内容搬进接收寄存器 RDR，同时 RXNE 也置成了 1。RM0008 的 27.3.3 节接着说了句要紧的话，RXNE 必须赶在下一个字符的接收结束之前被清掉，不然溢出的错误就来了（overrun error）<RefLink id="4" preview="RM0008, 27.3.3：RXNE 须在下一字符接收结束前清零，否则溢出" />。因为 RDR 里的格子只有一间，RXNE 没清就说明格子里还有没人取的字节，移位寄存器里新收的那帧就搬不进来。

那真溢出了丢的是什么？同一节的原文写得明明白白，咱们照着念给您：ORE 对应的位被置成 1，RDR 里的旧数据不丢，读出来还是完好的。移位寄存器里的内容会被覆盖，从这一刻起溢出期间收到的数据就全丢了。ORE 那边只要您开着 RXNEIE，中断也一样会来敲您的门<RefLink id="5" preview="RM0008, 27.3.3：溢出时 ORE 置位，RDR 旧数据保留，移位寄存器被覆盖，其后数据丢失" />。所以在轮询版里被错过的，严格说是新进来的字节，旧的那个还躺在 RDR 里等轮询来捡，只是队列已经断掉了，后面排队的字节全都进不来了。

```mermaid
flowchart LR
    A[RX 线上的一位一位] --> B[移位寄存器<br/>只存得下一帧]
    B -->|收满一帧| C[RDR<br/>只存得下一个字节]
    C -->|读 USART_DR<br/>清 RXNE| D[CPU 取走]
    C -->|RXNE 没人清| E[ORE 置 1<br/>移位寄存器被覆盖，字节丢]
    D --> F[环形缓冲排队<br/>主循环慢慢处理]
```

您看图就明白毛病出在哪儿了：从 RDR 到 CPU 的一段，是整条链路里唯一等软件的一段，主循环慢了半拍，B 到 C 的搬运就堵住了。堵住之后的出路有两个方向，一个是咱们把 D 那一步做得永远够快，另一个方向是在 CPU 的后面垫一层能存几十个字节的队列。前者是 DMA 的路子，咱们这一章不展开，后者就是这一页的环形缓冲。

## 环形缓冲：给字节排队的地方

环形缓冲的思路简单：一块固定大小的数组，配上一头一尾的两个下标，写数据的那一头在中断里只往前挪写位置（head），读数据的那一头在主循环里只往前挪读位置（tail），走到数组的末尾就绕回开头去，所以得了环形这个名字。两边各自只动自己的下标，谁也不碰对方的变量，中断和主循环就这么分了工。笔者把代码放在 `.dsh/rewrite/scratch/04-receive-interrupt/ringbuf-host/`，写成与硬件无关的样子，在电脑上把该验证的都验证了：

```c
/* ringbuffer.h */
typedef struct {
  uint8_t buf[64];           /* 容量固定 64，教学用；实际项目按最坏积压量定 */
  volatile uint8_t head;     /* 写位置：只有中断碰它 */
  volatile uint8_t tail;     /* 读位置：只有主循环碰它 */
  volatile uint16_t dropped; /* 满了放不下而丢掉的计数 */
} ringbuf_t;

int rb_push(ringbuf_t *rb, uint8_t b);  /* 满了返回 0，字节丢掉并计数 */
int rb_pop(ringbuf_t *rb, uint8_t *out); /* 空了返回 0，取到返回 1 */
```

满与空的判断值得您多看一眼：head 加一之后要是追上了还没读走的数据，就说明空位已经见底了，所以容量 64 的缓冲最多存 63 个字节，这个牺牲一格换判断简单是环形缓冲的经典做法。head 和 tail 两个下标都加了 `volatile`，因为中断和主循环在不同时刻各写各的，不加的话编译器优化可能把主循环里的读缓存进寄存器，看不见中断的修改。

电脑上的测试把缓冲的这几样行为各演了一遍。您去取空缓冲，它什么都不会给您。测试里咱们连放 63 个进去都放得下，第 64 个就放不下了，丢失的计数加了一。等咱们再取走一批把空位腾出来，下标就绕过数组的末尾回到开头，早进来的字节照样按进队的顺序出来。命令和输出咱们分开贴：

```bash
cd .dsh/rewrite/scratch/04-receive-interrupt/ringbuf-host
gcc -Wall -Wextra -O2 -std=c11 test_ring.c ringbuffer.c -o test_ring
./test_ring
```

```output
ring buffer: wraparound order OK, dropped=1
```

退出码是干干净净的 0，说明测试里的每一处断言都过了。这块缓冲将来要跑在您的板上，咱们按 Cortex-M3 的目标再单独编一遍，看看它占多大的地方：

```bash
cd .dsh/rewrite/scratch/04-receive-interrupt/ringbuf-host
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -ffunction-sections -fdata-sections -c ringbuffer.c -o ringbuffer.o
arm-none-eabi-size ringbuffer.o
```

```output
   text	   data	    bss	    dec	    hex	filename
    112	      0	      0	    112	     70	ringbuffer.o
```

这回编出来的目标文件里，缓冲的代码占 112 个字节，数组本体不在代码的 112 字节里，它是跟着用它的变量走的，咱们付出的代价很小。

## 把它装进中断

现在咱们把缓冲接到串口上。完整的工程笔者放在 `.dsh/rewrite/scratch/04-receive-interrupt/`，时钟还是咱们这一章一直用的 HSI 二分频经 PLL 十六倍频到 64 MHz，PA10 配的还是浮空输入，咱们只看新加的部分。初始化的末尾就是上面那两行 NVIC 和 CR1，中断处理函数咱们是这样写的：

```c
static ringbuf_t rx_rb;

void USART1_IRQHandler(void) {
  uint32_t sr = USART1->SR;                 /* 先读 SR，ORE 靠这次读参与清零 */
  uint8_t b = (uint8_t)(USART1->DR & 0xFF); /* 再读 DR：取走字节，顺带清 RXNE 和 ORE */
  if (sr & USART_SR_RXNE)
    rb_push(&rx_rb, b);
}
```

两个细节您得留意。头一个是 SR 得读在 DR 的前头，颠倒了就不管用，因为 ORE 的清零时序写的是读一次状态寄存器、跟着读一次数据寄存器，RM0008 的 27.6.1 节给每个错误标志都写了同一套清零的时序<RefLink id="6" preview="RM0008, 27.6.1：ORE 等标志按读 SR 再读 DR 的序列清零" />。另一个细节是它的函数体只有几行，咱们在里面不打印、不延时，把取字节和放缓冲这两件事做完了就撤，因为中断最快每 87 微秒就来打扰一次您，咱们在中断里多拖一微秒，攒下的积压就多一分。

主循环这边就轻松了，咱们有字节就取出来发回，顺便还盯着丢失的计数：

```c
for (;;) {
  if (rb_pop(&rx_rb, &c))
    usart1_putc(c);
  else if (rx_rb.dropped) {  /* 缓冲满了丢过字节，报一声再清计数 */
    usart1_putc('!');
    rx_rb.dropped = 0;
  }
}
```

整个工程咱们只编不烧录，编完咱们拿 nm 看一眼，确认咱们的中断函数真的进了向量表：

```bash
cd .dsh/rewrite/scratch/04-receive-interrupt
cmake -S . -B build -DCMAKE_BUILD_TYPE=RelWithDebInfo
cmake --build build -j4
arm-none-eabi-nm build/STM32F1.elf | grep " T USART1_IRQHandler"
```

```output
   text	   data	    bss	    dec	    hex	filename
    804	      0	     68	    872	    368	/home/charliechen/ST-forge/.dsh/rewrite/scratch/04-receive-interrupt/build/STM32F1.elf
0800010c T USART1_IRQHandler
```

大写的 T 表示这是个实打实的代码符号，落在 0x0800 010C 的位置上，同一批没用到的中断向量都还是弱定义，大家共用 Default_Handler 的地址。烧到板上回显的效果，槽位咱们留在下面。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill 开发板，串口线咱们接 PA9 和 PA10，咱们用调试器烧录就行）。
要观察什么：电脑上以 115200 连发一大段数据，比较不开 RXNEIE（轮询版）和开了 RXNEIE 加环形缓冲（中断版）各丢多少字节，咱们再让中断版故意在主循环里加长延时，看丢失计数什么时候开始涨。
预期现象：轮询版在主循环插入一段超过 87 微秒的处理时就开始丢字节，中断版能把整段数据完整地回显回来，主循环延时拉得比缓冲的 63 字节积压量还大时，`!` 的报警才冒出来。
手册依据：RM0008 的 27.3.3 节，RXNE 未及时清零触发溢出、移位寄存器被覆盖的那一段。
记录：待填的模板，咱们还没在开发板上验证过，上面的丢字节预估是从帧时长和缓冲容量推算的。
:::

HAL 的用户其实每天都在用这套机制，只是被包起来了，笔者把源码翻出来给您对照。HAL 驱动的 `stm32f1xx_hal_uart.c`（在 Src 目录下），2358 行起的 `HAL_UART_IRQHandler` 把 SR、CR1、CR3 一口气读进局部变量，头一步查的是有没有错误标志，没有错误而 RXNE 和 RXNEIE 也都在的话，就把用户缓冲区的搬运交给 `UART_Receive_IT`，搬运的动作就是读一次 DR，3631 行起的函数体里那一句赋值就是它<RefLink id="7" preview="stm32f1xx_hal_uart.c：2358 行查标志后分发，3631 行读 DR 取字节" />。您要是在 HAL 下见过 `HAL_UART_ErrorCallback` 被莫名调进来，多半是 ORE 干的好事，源码把溢出当成阻断性的错误（blocking error）来处理，直接把接收停掉了再回调<RefLink id="8" preview="stm32f1xx_hal_uart.c：ORE 被当作 blocking error，停接收并调 ErrorCallback" />。咱们寄存器版的处理更宽松，ORE 在咱们这儿只是丢几个字节，接收的流程照常不停，两种取舍您按自己的应用挑。

## 本章自检

串口章到这一页就收官了，咱们把下面的清单过一遍，都答得上来就算过了。

- [ ] 一帧数据十个位各干什么，115200 波特下一帧多久（[一帧数据与波特率](./01-frame-and-baud)）
- [ ] 四个寄存器各管什么，64 MHz 配 115200 往 BRR 里写什么（[收发状态与波特率寄存器](./02-registers)）
- [ ] TXE 和 RXNE 各在什么时候置位、怎么清（[收发状态与波特率寄存器](./02-registers)）
- [ ] 轮询回显慢在哪，为什么短时间忙别的事不丢字节、忙过了就丢（[轮询回显](./03-polling-echo)与本页）
- [ ] RXNEIE 在哪个寄存器第几位，37 号中断怎么开进 NVIC，处理函数怎么接进向量表（本页）
- [ ] 字节丢在移位寄存器和 RDR 的哪一步，ORE 置位后哪些数据还在、哪些没了（本页）

这一章的内容咱们交代一下底细，波特率分频值和帧时长是算出来的，环形缓冲的正确性是电脑上跑测试验证的，固件是交叉编译通过的。中断回显实际丢多少字节、缓冲满了报警灵不灵，都得等咱们把板上实验跑完回来补，咱们还没有在开发板上验证过。串口的下一站是 I2C，那边换一条共用时钟的串行总线接着练。

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx Reference Manual"
    publisher="ST"
    year="Rev 21"
    chapter="27.6.4"
    quotes="Bit 5 RXNEIE: RXNE interrupt enable || 1: A USART interrupt is generated whenever ORE=1 or RXNE=1 in the USART_SR register"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="PM0056: STM32F10x Cortex-M3 programming manual"
    publisher="ST"
    year="2018"
    chapter="4.3.2"
    quotes="Interrupt set-enable registers (NVIC_ISERx)"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx Reference Manual"
    publisher="ST"
    year="Rev 21"
    chapter="27.4"
    quotes="Table 196. USART interrupt requests || The USART interrupt events are connected to the same interrupt vector"
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx Reference Manual"
    publisher="ST"
    year="Rev 21"
    chapter="27.3.3"
    quotes="The RXNE bit must be cleared before the end of the reception of the next character to avoid an overrun error"
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx Reference Manual"
    publisher="ST"
    year="Rev 21"
    chapter="27.3.3"
    quotes="The ORE bit is set. || The RDR content will not be lost. || The shift register will be overwritten. After that point, any data received during overrun is lost."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx Reference Manual"
    publisher="ST"
    year="Rev 21"
    chapter="27.6.1"
    quotes="It is cleared by a software sequence (an read to the USART_SR register followed by a read to the USART_DR register)"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL driver, stm32f1xx_hal_uart.c"
    publisher="ST"
    year="仓库 third_party 子模块"
    chapter="HAL_UART_IRQHandler（2358 行）与 UART_Receive_IT（3631 行）"
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL driver, stm32f1xx_hal_uart.c"
    publisher="ST"
    year="仓库 third_party 子模块"
    chapter="HAL_UART_IRQHandler 内 ORE 分支"
    quotes="If Overrun error occurs, or if any error occurs in DMA mode reception, consider error as blocking"
  />
</ReferenceCard>
