---
title: 收发状态与波特率寄存器
description: 串口的四个寄存器各自管什么，配 115200 该往波特率寄存器里写什么值，发送前看 TXE、收到数据看 RXNE，ORE、NE、FE 这些错误标志住在哪、怎么清。
chapter: 8
order: 2
tags:
  - blue-pill
  - usart
difficulty: intermediate
---

# 收发状态与波特率寄存器

上一页[一帧数据与波特率](./01-frame-and-baud)末尾咱们留了话，说这回要翻寄存器了。这一页咱们真的翻开，回答四个问题：想把串口配成 115200 的时候，该往哪个寄存器写什么值，发送之前看的是哪个标志位，对方发来的数据到了咱们从哪里知道，线上出了错又是看哪里。这一页咱们还是在地址上打交道，寄存器躺在[内存映射那一章](../../03-memory/01-memory-map/02-f103-on-the-map)讲过的那片外设区里，咱们读写它，也就是读写地址，这层底子在点灯和按键那两章里已经踩过一遍了。

## 四个寄存器，住在一个地址段里

咱们板上的 STM32F103C8T6 带着三个串口，这一章用的是 USART1。RM0008 的存储器映射表把 0x4001 3800 到 0x4001 3BFF 这一段，划给了 USART1<RefLink id="1" preview="RM0008，存储器映射表：0x4001 3800–0x4001 3BFF 划给 USART1" />。咱们拿 grep 在 CMSIS 的头文件里对了一遍，写的是同一件事：

```bash
grep -n "USART1_BASE\|USART2_BASE\|USART3_BASE" \
  third_party/STM32CubeF1/Drivers/CMSIS/Device/ST/STM32F1xx/Include/stm32f103xb.h
```

```output
593:#define USART2_BASE           (APB1PERIPH_BASE + 0x00004400UL)
594:#define USART3_BASE           (APB1PERIPH_BASE + 0x00004800UL)
611:#define USART1_BASE           (APB2PERIPH_BASE + 0x00003800UL)
```

咱们给您指一下，USART1 是挂在 APB2 总线上的（基地址是 APB2 外设段加 0x3800），USART2 和 USART3 是挂在 APB1 上的。哪根总线不只是个地址算术问题，因为它决定了喂给外设的时钟是 PCLK2 还是 PCLK1，这个差别上一页算波特率的时候已经露过面了。

基地址里面住着几个按偏移排列的寄存器，这一页咱们用得上的有四个，RM0008 的 27.6.8 节寄存器映射表列了它们的全家<RefLink id="2" preview="RM0008, 27.6.8 USART register map：SR 0x00，DR 0x04，BRR 0x08，CR1 0x0C" />：

| 偏移 | 寄存器 | 它管什么 |
| --- | --- | --- |
| 0x00 | USART_SR | 状态。收发走到哪一步了，出没出错，全在这一个寄存器的各个位上 |
| 0x04 | USART_DR | 数据。写它就是发，读它就是收 |
| 0x08 | USART_BRR | 波特率。115200 还是 9600，由写进它的分频值定 |
| 0x0C | USART_CR1 | 控制。开不开串口、开不开收发、开不开中断，是它的各个位 |

咱们写 C 代码的时候不用手算地址，CMSIS 头文件早把整套寄存器定义成了结构体，编译器替咱们把偏移加进去。

## 状态寄存器：发之前看 TXE，收到看 RXNE

状态寄存器 USART_SR 是咱们跟串口对话的窗口，每个标志占用其中的一位。这一页咱们挑两个用得最勤的来讲，都在收发的路上，出了错要看的那几位放到最后一节。

TXE 占的是第 7 位，它的全名是 Transmit data register empty。咱们照 RM0008 的 27.6.1 节念它的置位条件：发送寄存器 TDR 的内容搬进移位寄存器（串口真正按位往外发的那个级）那一刻，硬件把它的值置成 1，咱们写一次数据寄存器之后，它又被清回 0 了<RefLink id="3" preview="RM0008, 27.6.1：TXE 在 TDR 内容移入移位寄存器时置位，写 DR 清零" />。咱们给您白话一句，TXE 为 1 的意思是，您上一回塞进暂存格（TDR 就是这个格子）的字节已经进了发射口，可以塞下一个了。发送循环里等的就是它。

RXNE 占的是第 5 位，它的全名是 Read data register not empty。同一个章节写它的置位条件：移位寄存器收满一帧，内容搬进了接收寄存器 RDR，它就变成 1 了，咱们读一次数据寄存器，它又清回 0 了<RefLink id="4" preview="RM0008, 27.6.1：RXNE 在 RDR 收到数据时置位，读 DR 清零" />。它为 1 的意思是，线上进来的字节已经放进收件格了，就等您来取。

咱们把收发的心法归拢成一句话，发之前等 TXE 变 1 了咱们再写 DR，收到数据等 RXNE 变 1 了咱们再读 DR，两头的标志都是硬件自己清的。

## 数据寄存器：一个地址，两个格子

USART_DR 住的偏移是 0x04，它妙就妙在读和写走的是两个不同的物理寄存器。咱们往这个地址写，字节进的是发送寄存器 TDR，咱们从这个地址读，取的是接收寄存器 RDR。RM0008 的 27.6.2 节原话说，数据寄存器是身兼两职的，因为它是由两个寄存器组成的，一个管的是发送（TDR），另一个管的是接收（RDR）<RefLink id="5" preview="RM0008, 27.6.2：DR 读写分别落在 TDR 与 RDR 两个寄存器上" />。咱们读它不会把要发的字节弄丢，写它也不会污染刚收到的字节，因为咱们读和写走的各是各的格子，要发的字节和刚收到的字节不在一格。

## 波特率寄存器：115200 配在 64 MHz 上写 0x22C

波特率寄存器 USART_BRR 住的偏移是 0x08，它的 15 到 4 位是 DIV_Mantissa（分频值的整数部分），3 到 0 位是 DIV_Fraction（分频的小数部分，一格是十六分之一的步长）<RefLink id="6" preview="RM0008, 27.6.3：BRR 的高 12 位是 DIV_Mantissa，低 4 位是 DIV_Fraction" />。上一页已经把公式写过了，波特率的算法是 fCK 除以 16 乘 USARTDIV，USART1 的 fCK 是 PCLK2。现在咱们把它落到自己板上算一遍。

黄金模板的时钟配置在 `project/0_template/firmware/system.c` 里，HSI 的八兆赫二分频后经 PLL 十六倍频，SYSCLK 到了 64 MHz，APB2 是不分频的，所以 PCLK2 也是 64 MHz。按公式算给您看，USARTDIV 的算法，是拿 64000000 除以 16 再除以 115200 得出来的。咱们真算了一遍，程序放在了 `.dsh/rewrite/scratch/02-registers/brr_64mhz.py`：

```bash
python3 .dsh/rewrite/scratch/02-registers/brr_64mhz.py
```

```output
fCK=64 MHz, want 115200: USARTDIV ideal=34.7222, mantissa=34, fraction=12, BRR=0x22C (34+12/16=34.75), actual=115107.91, error=-0.08%
```

咱们把 64 MHz 那行读给您听：理想分频值是 34.7222，整数部分 34 咱们进 DIV_Mantissa，小数部分的 0.7222 乘十六约等于 11.56，四舍五入取 12 进了 DIV_Fraction，合起来咱们往 BRR 里写 0x22C。咱们算出来的实际波特率是 115107.91，偏差落在了百分之负 0.08，远在 27.3.5 节给的百分之几的容忍度之下，您放心用。

HAL 是怎么算这个值的呢？咱们用探测脚本 firmware_probe.sh（在仓库的 `.dsh/rewrite/tools/` 下面，它给编好的固件跑 binutils，调试那一章用过它）找到它算波特率的函数，路径是 third_party/STM32CubeF1/Drivers/STM32F1xx_HAL_Driver/Src/ 下的 `stm32f1xx_hal_uart.c`，里面的 `UART_SetConfig` 咱们抄了关键的一段<RefLink id="10" preview="stm32f1xx_hal_uart.c, UART_SetConfig：USART1 取 PCLK2，写入 BRR" />：

```c
  if(huart->Instance == USART1)
    pclk = HAL_RCC_GetPCLK2Freq();
  else
    pclk = HAL_RCC_GetPCLK1Freq();

  /*-------------------------- USART BRR Configuration ---------------------*/
#if defined(USART_CR1_OVER8)
  if (huart->Init.OverSampling == UART_OVERSAMPLING_8)
    huart->Instance->BRR = UART_BRR_SAMPLING8(pclk, huart->Init.BaudRate);
  else
    huart->Instance->BRR = UART_BRR_SAMPLING16(pclk, huart->Init.BaudRate);
#else
  huart->Instance->BRR = UART_BRR_SAMPLING16(pclk, huart->Init.BaudRate);
#endif /* USART_CR1_OVER8 */
```

咱们一看就乐了，这段代码跟咱们上面推的一模一样，USART1 取的是 PCLK2，其余的取 PCLK1。F1 的串口没有 OVER8 这个位，所以落到最后一行，用十六倍采样的宏把 BRR 算出来写进寄存器。宏的家安在 `stm32f1xx_hal_uart.h` 里。咱们写了个静态断言，让编译器亲自核一遍这个宏在 64 MHz、115200 之下的展开结果，程序和编译命令都放在了 `.dsh/rewrite/scratch/02-registers/hal_brr_check.c`：

```bash
D=third_party/STM32CubeF1/Drivers
arm-none-eabi-gcc -mcpu=cortex-m3 -mthumb -O2 -DSTM32F103xB -DUSE_HAL_DRIVER \
  -I$D/CMSIS/Include -I$D/CMSIS/Device/ST/STM32F1xx/Include \
  -I$D/STM32F1xx_HAL_Driver/Inc -Iproject/0_template/firmware \
  -c .dsh/rewrite/scratch/02-registers/hal_brr_check.c \
  -o .dsh/rewrite/scratch/02-registers/hal_brr_check.o
```

```output
（无输出，编译退出码 0，静态断言通过）
```

咱们自己手算的和 HAL 算的在同一个值上会师了，往后咱们写 `USART1->BRR = 0x22C`，或者交给 HAL 的 `BaudRate = 115200`，两条路走的是同一个数。

::: warning
咱们提醒您一句，RM0008 在 27.3.4 节写过了，写 BRR 之后新的分频值才生效，通信进行到一半的时候咱们不要去改它，不然这帧数据两边就对不上拍了。
:::

## 控制寄存器：最小可用配置就三位

控制寄存器 1（USART_CR1）住的偏移是 0x0C，位的名堂最多，咱们挑必须动手的几个，照 RM0008 的 27.6.4 节摆进表里<RefLink id="7" preview="RM0008, 27.6.4：CR1 的 UE 在第 13 位、M 在第 12 位、TE 在第 3 位、RE 在第 2 位" />：

| 位 | 名字 | 咱们怎么用它 |
| --- | --- | --- |
| 13 | UE（USART enable） | 串口的总开关，清零的时候预分频器和输出都停了 |
| 12 | M（字长） | 清零是八个数据位，置一是九个，咱们用默认的八位，写零就行 |
| 3 | TE（Transmitter enable） | 发送器的开关，置一它才肯上线路 |
| 2 | RE（Receiver enable） | 接收器的开关，置一之后接收器就开始在线上找起始位了 |

咱们把 UE、TE、RE 三个位置一，别的保持复位值，往 CR1 里写的就是 0x200C。字长咱们取八位，停止位咱们取一个（它的个数在 CR2 里管，默认的恰好是一个），校验咱们的配置里没有，正好是上一页咱们跟串口助手约好的那个格式。

不过 CR1 还有一排中断使能位，TXEIE、TCIE、RXNEIE 这样的位，它们自己是不收发的，只决定状态寄存器里哪个标志置位的时候往 [NVIC](../../04-exceptions/01-exception-model/05-priority) 喊一嗓子。咱们轮询的时候用不着它们，等讲到[接收中断与环形缓冲](./04-receive-interrupt)的那一页，RXNEIE 就是主角了。

## 时钟和引脚也得伺候到

寄存器配完了还不算完，时钟和引脚这两件事也是要办的，好在都在前面的章节里铺过路。外设时钟这一层的事，[时钟门控那一页](../../05-boot-and-clock/02-clock-tree/04-peripheral-clock-gates)讲过了，RCC 的 APB2ENR 里不给 USART1EN 置位，USART1 的寄存器咱们一个都写不进去，它在 CMSIS 头文件里的名字是 `RCC_APB2ENR_USART1EN`。串口是挂在 APB2 上的，咱们开的就是 APB2 的门。引脚这一层的事，串口的信号要从脚上过，咱们得把 PA9 交给串口当发送脚。数据手册的引脚定义表写了，PA9 的复用功能里有 USART1_TX，PA10 的复用功能里有 USART1_RX，封装是 LQFP48 的话，它们占的是第 30 和第 31 脚<RefLink id="8" preview="DS5319 引脚表：PA9 复用 USART1_TX，PA10 复用 USART1_RX，LQFP48 第 30、31 脚" />。复用功能还能搬到别的脚上，表里带脚注 9 的标记说的就是这件事，咱们不动默认映射。

原理图咱们也翻开核过了，这两根线从芯片直接连到了板边的单排排针上，PA9 和 PA10 是相邻的，旁边的就是 PA8 和 PA11（咱们参考的是社区流传版 `blue_pill_schematic.pdf`，板厂的原件没在手里），实物上就是丝印写着 A9 和 A10 的孔位。所以接 USB 转串口小板的时候，咱们把小板的 RX 接到板上 A9（板的发送），小板 TX 接到板上 A10（板的接收），再共地，交叉相接的道理上一页讲过了。

GPIO 这边咱们还要配一下方向，PA9 配的是复用推挽输出，PA10 配的是浮空输入，位段的手法在 [GPIO 输出那一章里讲配置寄存器的那一页](../01-gpio-and-led/03-configuration-registers)写过同款的，这里就不展开了。下面这段回显骨架把整条链路串起来了，收进来一个字节之后咱们原样发回去，咱们把它复制到 scratch 里编过了，板上还没有真的跑：

```c
void usart1_init(void) {
  RCC->APB2ENR |= RCC_APB2ENR_USART1EN | RCC_APB2ENR_IOPAEN | RCC_APB2ENR_AFIOEN;

  /* PA9 = USART1_TX: 复用推挽输出，50 MHz（CNF=10, MODE=11） */
  GPIOA->CRH = (GPIOA->CRH & ~GPIO_CRH_CNF9_Msk & ~GPIO_CRH_MODE9_Msk)
             | (0b10 << GPIO_CRH_CNF9_Pos) | (0b11 << GPIO_CRH_MODE9_Pos);
  /* PA10 = USART1_RX: 浮空输入（CNF=01, MODE=00） */
  GPIOA->CRH = (GPIOA->CRH & ~GPIO_CRH_CNF10_Msk & ~GPIO_CRH_MODE10_Msk)
             | (0b01 << GPIO_CRH_CNF10_Pos);

  USART1->BRR = 0x22C;                      /* 64 MHz / 16 / 115200，见上文 */
  USART1->CR1 = USART_CR1_UE | USART_CR1_TE | USART_CR1_RE;
}

void usart1_putc(char c) {
  while (!(USART1->SR & USART_SR_TXE)) { /* 等 TDR 空出来 */ }
  USART1->DR = (uint8_t)c;
}

char usart1_getc(void) {
  while (!(USART1->SR & USART_SR_RXNE)) { /* 等收到数据 */ }
  return (char)(USART1->DR & 0xFF);
}
```

三个函数正好对着前面的三节，init 按时钟、引脚、BRR、CR1 的顺序摆好配置，putc 等的是 TXE 再写 DR，getc 等的是 RXNE 再读 DR。等 TXE 的空转循环就是轮询，它在简单场景是够用的，代价是 CPU 干等着没别的活，下一页[轮询回显](./03-polling-echo)咱们把它写成完整能跑的程序。

## 出错看哪里：SR 的低四位

线上的事不会永远一帆风顺，出错的位置也在状态寄存器里，低四位每位的名目，RM0008 的 27.6.1 节都写了，咱们照着摆<RefLink id="9" preview="RM0008, 27.6.1：ORE 第 3 位、NE 第 2 位、FE 第 1 位、PE 第 0 位" />：

| 位 | 名字 | 它置位的时候发生了什么 | 咱们怎么对待 |
| --- | --- | --- | --- |
| 3 | ORE（溢出） | RDR 里还压着没被取走的字节（RXNE 还是 1），移位寄存器又收满了一帧要往里搬 | 旧数据不丢，丢的是移位寄存器里的新帧，手册原话有交代，取件要勤快 |
| 2 | NE（噪声） | 采样的多数票没能全票通过 | 数据照样收，只是收得带疑点 |
| 1 | FE（帧错误） | 停止位该高的时刻量到了低 | 多半是两边波特率没对齐或者线上干扰太大，上一页讲停止位时提过一嘴 |
| 0 | PE（校验错误） | 校验位对不上 | 只在开了校验时有意义，咱们没开，放着不管它 |

ORE、NE、FE 的清法都是同一套，咱们读了状态寄存器，跟着读了数据寄存器，两步走完它们就归零了。读 DR 本身就已经能清 RXNE 了，所以正常的收件循环顺手就把错误标志清了。要是只在出错的时候才看它们，您注意这个顺序就好，只读 SR 不读 DR 的话，标志是赖着不走的。

::: details 实验记录（待补）
验证层：真板（咱们手里的 Blue Pill，加一块 USB 转串口的小板）。
要观察什么：咱们把板上固件按 0x22C 配成 115200，让串口助手拿 115200 连一次、故意改用 9600 的档再连一次，对比两回收到的字。
预期现象：115200 那一回咱们看到的是正常文本，9600 那一回看到的是乱码，因为两边每位的时长差了十二倍，接收方采样点全错了位，这正好把上一页波特率对表的说法坐一回实。乱码那会儿咱们要是读 ORE 和 FE，多半也是置位的。
手册依据：RM0008 的 27.6.3 节给了分频公式与 BRR 位定义，27.6.1 节写了 FE 与 ORE 的置位条件。
记录：待填的模板，咱们还没有在开发板上验证过。
:::

<ReferenceCard>
  <ReferenceItem
    id="1"
    author="STMicroelectronics"
    title="RM0008: STM32F101xx, STM32F102xx, STM32F103xx, STM32F105xx and STM32F107xx reference manual"
    publisher="ST"
    year="2021"
    chapter="存储器映射表"
    quotes="0x4001 3800 - 0x4001 3BFF USART1"
  />
  <ReferenceItem
    id="2"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.6.8"
    quotes="USART_SR 0x00，USART_DR 0x04，USART_BRR 0x08，USART_CR1 0x0C"
  />
  <ReferenceItem
    id="3"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.6.1"
    quotes="Bit 7 TXE: Transmit data register empty. This bit is set by hardware when the content of the TDR register has been transferred into the shift register."
  />
  <ReferenceItem
    id="4"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.6.1"
    quotes="Bit 5 RXNE: Read data register not empty. This bit is set by hardware when the content of the RDR shift register has been transferred to the USART_DR register."
  />
  <ReferenceItem
    id="5"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.6.2"
    quotes="The Data register performs a double function (read and write) since it is composed of two registers, one for transmission (TDR) and one for reception (RDR)."
  />
  <ReferenceItem
    id="6"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.6.3"
    quotes="Bits 15:4 DIV_Mantissa[11:0]: mantissa of USARTDIV || Bits 3:0 DIV_Fraction[3:0]: fraction of USARTDIV"
  />
  <ReferenceItem
    id="7"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.6.4"
    quotes="Bit 13 UE: USART enable || Bit 12 M: Word length || Bit 3 TE: Transmitter enable || Bit 2 RE: Receiver enable"
  />
  <ReferenceItem
    id="8"
    author="STMicroelectronics"
    title="DS5319: STM32F103x8/xB datasheet"
    publisher="ST"
    year="2021"
    chapter="引脚定义表"
    quotes="PA9 (LQFP48 pin 30): USART1_TX default alternate function || PA10 (LQFP48 pin 31): USART1_RX default alternate function"
  />
  <ReferenceItem
    id="9"
    author="STMicroelectronics"
    title="RM0008: STM32F10x reference manual"
    publisher="ST"
    year="2021"
    chapter="27.6.1"
    quotes="Bit 3 ORE: Overrun error || Bit 2 NE: Noise error flag || Bit 1 FE: Framing error || Bit 0 PE: Parity error"
  />
  <ReferenceItem
    id="10"
    author="STMicroelectronics"
    title="STM32CubeF1 HAL driver, stm32f1xx_hal_uart.c / stm32f1xx_hal_uart.h"
    publisher="ST"
    year="2016"
    chapter="UART_SetConfig / UART_BRR_SAMPLING16"
    quotes="huart->Instance->BRR = UART_BRR_SAMPLING16(pclk, huart->Init.BaudRate);"
  />
</ReferenceCard>
